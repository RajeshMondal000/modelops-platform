
import logging

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    status,
)
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.dependencies import require_runtime_auth
from app.db.session import get_db
from app.models.dataset import Dataset
from app.models.preprocessing_run import PreprocessingRun
from app.schemas.preprocessing import (
    PreprocessingRequest,
    PreprocessingRunListResponse,
    PreprocessingRunResponse,
)
from app.services.preprocessing_service import execute_preprocessing
from app.services.storage import resolve_storage_key


logger = logging.getLogger("modelops.preprocessing")

router = APIRouter()


@router.post(
    "/datasets/{dataset_id}/run",
    response_model=PreprocessingRunResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_preprocessing_run(
    dataset_id: str,
    payload: PreprocessingRequest,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    source_dataset = db.get(Dataset, dataset_id)

    if source_dataset is None:
        raise HTTPException(
            status_code=404,
            detail="Source dataset not found.",
        )

    try:

        source_path = resolve_storage_key(
            source_dataset.storage_key
        )

        if not source_path.is_file():
            raise HTTPException(
                status_code=410,
                detail="Source dataset file is missing.",
            )

        run = execute_preprocessing(
            db=db,
            source_dataset=source_dataset,
            source_path=source_path,
            request=payload,
        )

        return run

    except HTTPException:
        raise

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except Exception as exc:

        logger.exception(
            "Preprocessing failed for dataset %s",
            dataset_id,
        )

        raise HTTPException(
            status_code=500,
            detail="Preprocessing failed due to an internal error.",
        ) from exc


@router.get(
    "/runs",
    response_model=PreprocessingRunListResponse,
)
def list_preprocessing_runs(
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    total = db.scalar(
        select(func.count()).select_from(PreprocessingRun)
    ) or 0

    items = db.scalars(
        select(PreprocessingRun)
        .order_by(PreprocessingRun.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()

    return PreprocessingRunListResponse(
        items=[PreprocessingRunResponse.model_validate(item) for item in items],
        total=total,
    )
