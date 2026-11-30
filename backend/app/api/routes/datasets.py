
import hashlib
import logging
import os

from pathlib import Path
from uuid import uuid4

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.schemas.profile import DatasetProfile
from app.services.profile_service import profile_csv

from app.auth.dependencies import require_runtime_auth
from app.core.config import settings
from app.db.session import get_db
from app.models.dataset import Dataset
from app.schemas.dataset import (
    DatasetDeleteResponse,
    DatasetListResponse,
    DatasetPreviewResponse,
    DatasetResponse,
)
from app.services.csv_service import (
    inspect_csv,
    read_csv_preview,
)
from app.services.storage import (
    ensure_dataset_directory,
    resolve_storage_key,
)

from app.services.lifecycle_service import (
    LifecycleConflictError,
    delete_dataset_safely,
)


logger = logging.getLogger("modelops.datasets")

router = APIRouter()


CHUNK_SIZE = 1024 * 1024
MAX_FILENAME_LENGTH = 255


def get_dataset_or_404(
    dataset_id: str,
    db: Session,
) -> Dataset:

    dataset = db.get(Dataset, dataset_id)

    if dataset is None:
        raise HTTPException(
            status_code=404,
            detail="Dataset not found.",
        )

    return dataset


def get_existing_dataset_file(dataset: Dataset) -> Path:

    try:
        path = resolve_storage_key(dataset.storage_key)
    except ValueError as exc:
        logger.error("Invalid storage key for dataset %s", dataset.id)
        raise HTTPException(
            status_code=500,
            detail="Dataset storage metadata is invalid.",
        ) from exc

    if not path.is_file():
        raise HTTPException(
            status_code=410,
            detail="Dataset file is missing from local storage.",
        )

    return path


# =====================================================
# UPLOAD
# =====================================================

@router.post(
    "/upload",
    response_model=DatasetResponse,
    status_code=status.HTTP_201_CREATED,
)
def upload_dataset(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    raw_filename = (file.filename or "").replace("\\", "/")
    filename = raw_filename.rsplit("/", 1)[-1].strip()

    if not filename:
        raise HTTPException(
            status_code=400,
            detail="A filename is required.",
        )

    if len(filename) > MAX_FILENAME_LENGTH:
        raise HTTPException(
            status_code=422,
            detail="Filename is too long. Maximum length is 255 characters.",
        )

    if Path(filename).suffix.lower() != ".csv":
        raise HTTPException(
            status_code=415,
            detail="Only .csv files are supported.",
        )

    dataset_id = str(uuid4())
    storage_key = f"{dataset_id}.csv"

    root = ensure_dataset_directory()

    temporary_path = root / f"{dataset_id}.part"
    final_path = root / storage_key

    max_bytes = settings.max_dataset_size_mb * 1024 * 1024

    size_bytes = 0
    checksum = hashlib.sha256()

    try:

        # Stream the file to disk. Do not load the whole file into RAM.
        with temporary_path.open("xb") as destination:

            while True:

                chunk = file.file.read(CHUNK_SIZE)

                if not chunk:
                    break

                size_bytes += len(chunk)

                if size_bytes > max_bytes:
                    raise HTTPException(
                        status_code=413,
                        detail=(
                            "Dataset exceeds the maximum upload size "
                            f"of {settings.max_dataset_size_mb} MB."
                        ),
                    )

                destination.write(chunk)
                checksum.update(chunk)

        if size_bytes == 0:
            raise HTTPException(
                status_code=422,
                detail="The uploaded file is empty.",
            )

        try:
            columns, row_count = inspect_csv(temporary_path)
        except ValueError as exc:
            raise HTTPException(
                status_code=422,
                detail=str(exc),
            ) from exc

        # Atomic rename after successful validation.
        os.replace(temporary_path, final_path)

        dataset = Dataset(
            id=dataset_id,
            filename=filename,
            storage_key=storage_key,
            file_format="csv",
            size_bytes=size_bytes,
            sha256=checksum.hexdigest(),
            row_count=row_count,
            columns=columns,
        )

        db.add(dataset)
        db.commit()
        db.refresh(dataset)

        return dataset

    except HTTPException:
        db.rollback()

        temporary_path.unlink(missing_ok=True)
        final_path.unlink(missing_ok=True)

        raise

    except Exception as exc:
        db.rollback()

        temporary_path.unlink(missing_ok=True)
        final_path.unlink(missing_ok=True)

        logger.exception("Dataset upload failed.")

        raise HTTPException(
            status_code=500,
            detail="Dataset upload failed due to an internal error.",
        ) from exc

    finally:
        file.file.close()


# =====================================================
# LIST DATASETS
# =====================================================

@router.get(
    "",
    response_model=DatasetListResponse,
)
def list_datasets(
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    total = db.scalar(
        select(func.count()).select_from(Dataset)
    ) or 0

    items = db.scalars(
        select(Dataset)
        .order_by(Dataset.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()

    return DatasetListResponse(
        items=[DatasetResponse.model_validate(item) for item in items],
        total=total,
        offset=offset,
        limit=limit,
    )


# =====================================================
# DATASET DETAILS
# =====================================================

@router.get(
    "/{dataset_id}",
    response_model=DatasetResponse,
)
def get_dataset(
    dataset_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    return get_dataset_or_404(dataset_id, db)


# =====================================================
# DATASET PREVIEW
# =====================================================

@router.get(
    "/{dataset_id}/preview",
    response_model=DatasetPreviewResponse,
)
def preview_dataset(
    dataset_id: str,
    limit: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    dataset = get_dataset_or_404(dataset_id, db)
    path = get_existing_dataset_file(dataset)

    try:
        rows = read_csv_preview(path, limit)
    except (OSError, ValueError) as exc:
        logger.exception("Could not read dataset preview: %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail="Could not read the dataset preview.",
        ) from exc

    return DatasetPreviewResponse(
        dataset_id=dataset.id,
        filename=dataset.filename,
        columns=dataset.columns,
        rows=rows,
        total_rows=dataset.row_count,
        returned_rows=len(rows),
        has_more=dataset.row_count > len(rows),
    )


# =====================================================
# DATASET PROFILE
# =====================================================

@router.get(
    "/{dataset_id}/profile",
    response_model=DatasetProfile,
)
def get_dataset_profile(
    dataset_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    dataset = get_dataset_or_404(dataset_id, db)
    path = get_existing_dataset_file(dataset)

    try:
        profile = profile_csv(
            path=path,
            dataset_id=dataset.id,
            filename=dataset.filename,
        )

    except (OSError, ValueError) as exc:

        logger.exception(
            "Dataset profiling failed: %s",
            dataset_id,
        )

        raise HTTPException(
            status_code=422,
            detail=f"Could not profile dataset: {exc}",
        ) from exc

    # Detect files changed outside ModelOps since upload.
    if profile["row_count"] != dataset.row_count:
        raise HTTPException(
            status_code=409,
            detail=(
                "Dataset row count has changed since upload. "
                "Re-upload the dataset before profiling."
            ),
        )

    return DatasetProfile.model_validate(profile)



# =====================================================
# DELETE DATASET
# =====================================================

@router.delete(
    "/{dataset_id}",
    response_model=DatasetDeleteResponse,
)
def delete_dataset(
    dataset_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    dataset = get_dataset_or_404(
        dataset_id,
        db,
    )

    try:

        return delete_dataset_safely(
            db=db,
            dataset=dataset,
        )

    except LifecycleConflictError as exc:

        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except Exception as exc:

        db.rollback()

        logger.exception(
            "Could not delete dataset %s",
            dataset_id,
        )

        raise HTTPException(
            status_code=500,
            detail="Dataset deletion failed.",
        ) from exc

