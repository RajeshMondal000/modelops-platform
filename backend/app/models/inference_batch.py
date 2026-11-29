from datetime import datetime, timezone

from sqlalchemy import (
    DateTime,
    Float,
    Index,
    Integer,
    JSON,
    String,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class InferenceBatch(Base):

    __tablename__ = "inference_batches"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
    )

    model_name: Mapped[str] = mapped_column(
        String(128),
        nullable=False,
    )

    model_version: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
    )

    alias: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
    )

    task_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
    )

    target_column: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )

    feature_columns: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
    )

    # Transformed numeric feature rows, not original request records.
    feature_rows: Mapped[list[list[float]]] = mapped_column(
        JSON,
        nullable=False,
    )

    prediction_results: Mapped[list[dict]] = mapped_column(
        JSON,
        nullable=False,
    )

    row_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    latency_ms: Mapped[float] = mapped_column(
        Float,
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    __table_args__ = (
        Index(
            "ix_inference_batches_model_version_created",
            "model_name",
            "model_version",
            "created_at",
        ),
        Index(
            "ix_inference_batches_created_at",
            "created_at",
        ),
    )