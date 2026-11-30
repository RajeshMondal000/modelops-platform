import logging

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import delete, func, select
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

# =====================================================
# INFERENCE TELEMETRY LIFECYCLE
# =====================================================

def get_inference_telemetry_summary(
    db: Session,
    model_name: str,
    version: int,
) -> dict:

    row = db.execute(
        select(
            func.count(InferenceBatch.id),
            func.coalesce(
                func.sum(InferenceBatch.row_count),
                0,
            ),
            func.min(InferenceBatch.created_at),
            func.max(InferenceBatch.created_at),
        ).where(
            InferenceBatch.model_name == model_name,
            InferenceBatch.model_version == str(version),
        )
    ).one()

    batch_count, record_count, oldest, newest = row

    return {
        "model_name": model_name,
        "model_version": str(version),
        "batch_count": int(batch_count or 0),
        "record_count": int(record_count or 0),
        "oldest_created_at": (
            oldest.isoformat() if oldest else None
        ),
        "newest_created_at": (
            newest.isoformat() if newest else None
        ),
        "retention_days": settings.monitoring_retention_days,
    }


def delete_inference_telemetry_for_version(
    db: Session,
    model_name: str,
    version: int,
) -> dict:
    """
    Delete all inference telemetry for one registered model version.
    """

    filters = (
        InferenceBatch.model_name == model_name,
        InferenceBatch.model_version == str(version),
    )

    counts = db.execute(
        select(
            func.count(InferenceBatch.id),
            func.coalesce(
                func.sum(InferenceBatch.row_count),
                0,
            ),
        ).where(*filters)
    ).one()

    batch_count, record_count = counts

    try:

        db.execute(
            delete(InferenceBatch).where(*filters)
        )

        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "success": True,
        "model_name": model_name,
        "model_version": str(version),
        "deleted_batches": int(batch_count or 0),
        "deleted_records": int(record_count or 0),
        "message": "Inference telemetry cleared for this model version.",
    }


def delete_expired_inference_telemetry(
    db: Session,
    older_than_days: int,
) -> dict:
    """
    Permanently remove inference batches older than the requested age.

    This applies globally to all registered models and versions.
    """

    if older_than_days < 1 or older_than_days > 3650:
        raise ValueError(
            "older_than_days must be between 1 and 3650."
        )

    cutoff = (
        datetime.now(timezone.utc)
        - timedelta(days=older_than_days)
    )

    counts = db.execute(
        select(
            func.count(InferenceBatch.id),
            func.coalesce(
                func.sum(InferenceBatch.row_count),
                0,
            ),
        ).where(
            InferenceBatch.created_at < cutoff
        )
    ).one()

    batch_count, record_count = counts

    try:

        db.execute(
            delete(InferenceBatch).where(
                InferenceBatch.created_at < cutoff
            )
        )

        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "success": True,
        "older_than_days": older_than_days,
        "cutoff": cutoff.isoformat(),
        "deleted_batches": int(batch_count or 0),
        "deleted_records": int(record_count or 0),
        "message": "Expired inference telemetry deleted.",
    }