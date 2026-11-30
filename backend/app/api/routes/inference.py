from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
)

from app.auth.dependencies import require_runtime_auth

from app.schemas.inference import (
    PredictionRequest,
    PredictionResponse,
)

from app.services.inference_service import (
    InferenceConflictError,
    InferenceNotFoundError,
    InferenceUnavailableError,
    predict_records,
)

from app.services.monitoring_service import (
    get_inference_telemetry_summary,
    delete_inference_telemetry_for_version,
    delete_expired_inference_telemetry,
)

from sqlalchemy.orm import Session

from app.db.session import get_db

router = APIRouter()


@router.post(
    "/models/{model_name}/predict",
    response_model=PredictionResponse,
)

def predict(
    model_name: str,
    payload: PredictionRequest,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    try:

        return predict_records(
            model_name=model_name,
            records=payload.records,
            version=payload.version,
            alias=payload.alias,
            db=db,
        )

    except InferenceNotFoundError as exc:

        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc

    except InferenceConflictError as exc:

        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except ValueError as exc:

        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except InferenceUnavailableError as exc:

        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc

@router.get(
    "/models/{model_name}/versions/{version}/telemetry",
)
def get_version_telemetry(
    model_name: str,
    version: int,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    return get_inference_telemetry_summary(
        db=db,
        model_name=model_name,
        version=version,
    )


@router.delete(
    "/models/{model_name}/versions/{version}/telemetry",
)
def clear_version_telemetry(
    model_name: str,
    version: int,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    return delete_inference_telemetry_for_version(
        db=db,
        model_name=model_name,
        version=version,
    )


@router.delete("/telemetry/retention")
def cleanup_expired_telemetry(
    older_than_days: int = Query(
        ...,
        ge=1,
        le=3650,
    ),
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    try:

        return delete_expired_inference_telemetry(
            db=db,
            older_than_days=older_than_days,
        )

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc