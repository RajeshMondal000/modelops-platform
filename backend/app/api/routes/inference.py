from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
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