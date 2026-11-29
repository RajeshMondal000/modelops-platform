from datetime import datetime, timezone

from sqlalchemy import (
    DateTime,
    Index,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class TrainingRun(Base):

    __tablename__ = "training_runs"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
    )

    preprocessing_run_id: Mapped[str] = mapped_column(
        String(36),
        nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(20),
        default="queued",
        nullable=False,
    )

    config: Mapped[dict] = mapped_column(
        JSON,
        nullable=False,
    )

    results: Mapped[dict | None] = mapped_column(
        JSON,
        nullable=True,
    )

    mlflow_run_id: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
    )

    best_model_name: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
    )

    model_uri: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    error_message: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    __table_args__ = (
        Index(
            "ix_training_runs_preprocessing",
            "preprocessing_run_id",
        ),
        Index(
            "ix_training_runs_created_at",
            "created_at",
        ),
        Index(
            "ix_training_runs_status",
            "status",
        ),
    )