from datetime import datetime, timezone

from sqlalchemy import (
    DateTime,
    Float,
    Index,
    Integer,
    JSON,
    String,
    Boolean,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class MonitoringReport(Base):

    __tablename__ = "monitoring_reports"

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

    lookback_days: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    reference_rows: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    current_rows: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    total_columns: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    drifted_columns_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    drift_share: Mapped[float] = mapped_column(
        Float,
        nullable=False,
    )

    drift_detected: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
    )

    prediction_drift_detected: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
    )

    drifted_columns: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
    )

    column_results: Mapped[dict] = mapped_column(
        JSON,
        nullable=False,
    )

    # Full Evidently metric output, excluding visual widget payloads.
    report_data: Mapped[dict] = mapped_column(
        JSON,
        nullable=False,
    )

    window_start: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )

    window_end: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )

    generated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    __table_args__ = (
        Index(
            "ix_monitoring_reports_model_version_generated",
            "model_name",
            "model_version",
            "generated_at",
        ),
        Index(
            "ix_monitoring_reports_generated_at",
            "generated_at",
        ),
    )