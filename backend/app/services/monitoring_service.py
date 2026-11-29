import logging

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.inference_batch import InferenceBatch


logger = logging.getLogger("modelops.monitoring")


def persist_prediction_batch(
    db: Session,
    model_name: str,
    model_version: str,
    alias: str | None,
    task_type: str,
    target_column: str,
    transformed_features,
    prediction_results: list[dict],
    latency_ms: float,
) -> None:
    """
    Persist monitoring telemetry after successful inference.

    Only transformed feature values and model outputs are stored.
    Raw JSON request records are deliberately not persisted.

    A telemetry failure must never turn a successful prediction
    into a failed inference response.
    """

    try:

        feature_rows = (
            transformed_features
            .to_numpy(dtype="float64")
            .tolist()
        )

        batch = InferenceBatch(
            id=str(uuid4()),
            model_name=model_name,
            model_version=model_version,
            alias=alias,
            task_type=task_type,
            target_column=target_column,
            feature_columns=[
                str(column)
                for column in transformed_features.columns
            ],
            feature_rows=feature_rows,
            prediction_results=prediction_results,
            row_count=len(feature_rows),
            latency_ms=round(float(latency_ms), 3),
        )

        db.add(batch)

        # Remove old monitoring records according to the
        # configured local retention policy.
        cutoff = (
            datetime.now(timezone.utc)
            - timedelta(
                days=settings.monitoring_retention_days
            )
        )

        db.execute(
            delete(InferenceBatch).where(
                InferenceBatch.created_at < cutoff
            )
        )

        db.commit()

    except Exception:

        db.rollback()

        logger.exception(
            "Prediction succeeded, but monitoring telemetry "
            "could not be persisted for %s version %s.",
            model_name,
            model_version,
        )