import logging

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    status,
)
from sqlalchemy.orm import Session

from app.auth.dependencies import require_runtime_auth
from app.db.session import get_db

from app.models.preprocessing_run import PreprocessingRun
from app.models.training_run import TrainingRun

from app.schemas.registry import (
    RegisterModelRequest,
    SetModelAliasRequest,
)

from app.services.registry_service import (
    RegistryConflictError,
    RegistryNotFoundError,
    RegistryServiceUnavailable,
    delete_model_alias,
    list_model_versions,
    list_registered_models,
    register_training_run,
    set_model_alias,
    archive_registered_model_version,
    restore_registered_model_version,
    delete_registered_model_version,
    delete_empty_registered_model,
)
from app.models.dataset import Dataset

logger = logging.getLogger("modelops.registry.api")

router = APIRouter()


@router.post(
    "/register",
    status_code=status.HTTP_201_CREATED,
)
def register_model(
    payload: RegisterModelRequest,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    training_run = db.get(
        TrainingRun,
        payload.training_run_id,
    )

    if training_run is None:
        raise HTTPException(
            status_code=404,
            detail="Training run not found.",
        )

    preprocessing_run = db.get(
        PreprocessingRun,
        training_run.preprocessing_run_id,
    )

    if preprocessing_run is None:
        raise HTTPException(
            status_code=409,
            detail="The associated preprocessing run was not found.",
        )

    reference_dataset = db.get(
        Dataset,
        preprocessing_run.test_dataset_id,
    )

    if reference_dataset is None:
        raise HTTPException(
            status_code=409,
            detail="The held-out reference dataset is missing.",
        )

    try:

        return register_training_run(
            training_run=training_run,
            preprocessing_run=preprocessing_run,
            reference_dataset=reference_dataset,
            model_name=payload.name,
            description=payload.description,
        )

    except RegistryConflictError as exc:

        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except ValueError as exc:

        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except RegistryServiceUnavailable as exc:

        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc


@router.get("/models")
def get_registered_models(
    _token: str = Depends(require_runtime_auth),
):

    try:
        return {
            "items": list_registered_models(),
        }

    except RegistryServiceUnavailable as exc:

        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc


@router.get("/models/{model_name}/versions")
def get_model_versions(
    model_name: str,
    _token: str = Depends(require_runtime_auth),
):

    try:

        return {
            "items": list_model_versions(model_name),
        }

    except RegistryNotFoundError as exc:

        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc

    except ValueError as exc:

        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except RegistryServiceUnavailable as exc:

        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc


@router.post("/models/{model_name}/aliases")
def update_model_alias(
    model_name: str,
    payload: SetModelAliasRequest,
    _token: str = Depends(require_runtime_auth),
):

    try:

        return set_model_alias(
            model_name=model_name,
            version=payload.version,
            alias=payload.alias,
        )

    except RegistryConflictError as exc:

        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except RegistryNotFoundError as exc:

        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc

    except ValueError as exc:

        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except RegistryServiceUnavailable as exc:

        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc


@router.delete("/models/{model_name}/aliases/{alias}")
def remove_model_alias(
    model_name: str,
    alias: str,
    _token: str = Depends(require_runtime_auth),
):

    try:

        return delete_model_alias(
            model_name=model_name,
            alias=alias,
        )

    except RegistryNotFoundError as exc:

        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc

    except ValueError as exc:

        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except RegistryServiceUnavailable as exc:

        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc


@router.post("/models/{model_name}/versions/{version}/archive")
def archive_model_version(
    model_name: str,
    version: int,
    _token: str = Depends(require_runtime_auth),
):

    try:

        return archive_registered_model_version(
            model_name=model_name,
            version=version,
        )

    except RegistryConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except RegistryNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except RegistryServiceUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc


@router.post("/models/{model_name}/versions/{version}/restore")
def restore_model_version(
    model_name: str,
    version: int,
    _token: str = Depends(require_runtime_auth),
):

    try:

        return restore_registered_model_version(
            model_name=model_name,
            version=version,
        )

    except RegistryConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except RegistryNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except RegistryServiceUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc


@router.delete("/models/{model_name}/versions/{version}")
def permanently_delete_model_version(
    model_name: str,
    version: int,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    try:

        return delete_registered_model_version(
            db=db,
            model_name=model_name,
            version=version,
        )

    except RegistryConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except RegistryNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except RegistryServiceUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc


@router.delete("/models/{model_name}")
def permanently_delete_empty_model(
    model_name: str,
    _token: str = Depends(require_runtime_auth),
):

    try:

        return delete_empty_registered_model(
            model_name=model_name,
        )

    except RegistryConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except RegistryNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except RegistryServiceUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc