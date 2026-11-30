import logging

from datetime import datetime, timezone
from uuid import uuid4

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
from app.models.training_run import TrainingRun

from app.schemas.training import (
    TrainingRequest,
    TrainingRunListResponse,
    TrainingRunResponse,
)

from app.services.training_service import validate_training_request

from app.tasks.training import execute_training_job

from app.services.lifecycle_service import (
    LifecycleConflictError,
    LifecycleUnavailableError,
    delete_training_run_safely,
)

logger = logging.getLogger("modelops.training.api")

router = APIRouter()


@router.post(
    "/preprocessing-runs/{preprocessing_run_id}/train",
    response_model=TrainingRunResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def create_training_run(
    preprocessing_run_id: str,
    payload: TrainingRequest,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    preprocessing_run = db.get(
        PreprocessingRun,
        preprocessing_run_id,
    )

    if preprocessing_run is None:
        raise HTTPException(
            status_code=404,
            detail="Preprocessing run not found.",
        )

    # Only runs with a saved fitted transformer can be used.
    if not (preprocessing_run.config or {}).get(
        "preprocessor_artifact"
    ):
        raise HTTPException(
            status_code=409,
            detail=(
                "This preprocessing run does not have a saved "
                "fitted pipeline. Create a new preprocessing run."
            ),
        )

    train_dataset = db.get(
        Dataset,
        preprocessing_run.train_dataset_id,
    )

    test_dataset = db.get(
        Dataset,
        preprocessing_run.test_dataset_id,
    )

    if train_dataset is None or test_dataset is None:
        raise HTTPException(
            status_code=409,
            detail="Prepared training or test dataset is missing.",
        )

    try:

        selection_metric = validate_training_request(
            preprocessing_run.task_type,
            payload,
        )

    except ValueError as exc:

        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    training_config = payload.model_dump()

    training_config["selection_metric"] = selection_metric

    training_run = TrainingRun(
        id=str(uuid4()),
        preprocessing_run_id=preprocessing_run.id,
        status="queued",
        config=training_config,
    )

    db.add(training_run)
    db.commit()
    db.refresh(training_run)

    # Training is executed by a separate Celery worker.
    try:

        getattr(execute_training_job, "delay")(
            training_run.id
        )

    except Exception as exc:

        logger.exception(
            "Could not enqueue training job: %s",
            training_run.id,
        )

        training_run.status = "failed"

        training_run.error_message = (
            "Could not submit the training job. "
            "Check that RabbitMQ and the worker are running."
        )

        training_run.completed_at = datetime.now(
            timezone.utc
        )

        db.commit()

        raise HTTPException(
            status_code=503,
            detail=training_run.error_message,
        ) from exc

    return training_run


@router.get(
    "/runs",
    response_model=TrainingRunListResponse,
)
def list_training_runs(
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    total = db.scalar(
        select(func.count()).select_from(TrainingRun)
    ) or 0

    items = db.scalars(
        select(TrainingRun)
        .order_by(TrainingRun.created_at.desc())
        .offset(offset)
        .limit(limit)
    ).all()

    return TrainingRunListResponse(
        items=[
            TrainingRunResponse.model_validate(item)
            for item in items
        ],
        total=total,
        offset=offset,
        limit=limit,
    )


@router.get(
    "/runs/{training_run_id}",
    response_model=TrainingRunResponse,
)
def get_training_run(
    training_run_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    training_run = db.get(
        TrainingRun,
        training_run_id,
    )

    if training_run is None:
        raise HTTPException(
            status_code=404,
            detail="Training run not found.",
        )

    return training_run


@router.delete("/runs/{training_run_id}")
def delete_training_history(
    training_run_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    training_run = db.get(
        TrainingRun,
        training_run_id,
    )

    if training_run is None:

        raise HTTPException(
            status_code=404,
            detail="Training run not found.",
        )

    try:

        return delete_training_run_safely(
            db=db,
            training_run=training_run,
        )

    except LifecycleConflictError as exc:

        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except LifecycleUnavailableError as exc:

        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc

    except Exception as exc:

        db.rollback()

        logger.exception(
            "Could not delete training run %s",
            training_run_id,
        )

        raise HTTPException(
            status_code=500,
            detail="Training-history deletion failed.",
        ) from exc
