import logging

from datetime import datetime, timezone

from app.db.session import SessionLocal
from app.models.dataset import Dataset
from app.models.preprocessing_run import PreprocessingRun
from app.models.training_run import TrainingRun
from app.services.training_service import (
    execute_training_experiment,
)

from app.tasks.celery_app import celery_app


logger = logging.getLogger("modelops.training.worker")


@celery_app.task(
    name="app.tasks.training.execute_training_job",
)
def execute_training_job(training_run_id: str):

    db = SessionLocal()

    try:

        training_run = db.get(
            TrainingRun,
            training_run_id,
        )

        if training_run is None:
            logger.error(
                "Training run not found: %s",
                training_run_id,
            )
            return

        if training_run.status == "completed":
            return

        training_run.status = "running"

        training_run.started_at = datetime.now(
            timezone.utc
        )

        training_run.error_message = None

        db.commit()

        preprocessing_run = db.get(
            PreprocessingRun,
            training_run.preprocessing_run_id,
        )

        if preprocessing_run is None:
            raise ValueError(
                "The associated preprocessing run no longer exists."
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
            raise ValueError(
                "The prepared training or test dataset is missing."
            )

        result = execute_training_experiment(
            training_run=training_run,
            preprocessing_run=preprocessing_run,
            train_dataset=train_dataset,
            test_dataset=test_dataset,
        )

        training_run.status = "completed"

        training_run.results = result

        training_run.mlflow_run_id = result["mlflow_run_id"]

        training_run.best_model_name = result["best_model_name"]

        training_run.model_uri = result["model_uri"]

        training_run.completed_at = datetime.now(
            timezone.utc
        )

        db.commit()

        logger.info(
            "Training completed: %s",
            training_run_id,
        )

    except Exception as exc:

        logger.exception(
            "Training job failed: %s",
            training_run_id,
        )

        db.rollback()

        failed_run = db.get(
            TrainingRun,
            training_run_id,
        )

        if failed_run is not None:

            failed_run.status = "failed"

            failed_run.error_message = (
                f"{type(exc).__name__}: {exc}"
            )[:2000]

            failed_run.completed_at = datetime.now(
                timezone.utc
            )

            db.commit()

    finally:

        db.close()