
from datetime import datetime, timezone

from sqlalchemy import (
    BigInteger,
    DateTime,
    Float,
    Index,
    Integer,
    JSON,
    String,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class PreprocessingRun(Base):

    __tablename__ = "preprocessing_runs"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
    )

    source_dataset_id: Mapped[str] = mapped_column(
        String(36),
        nullable=False,
    )

    train_dataset_id: Mapped[str] = mapped_column(
        String(36),
        nullable=False,
    )

    test_dataset_id: Mapped[str] = mapped_column(
        String(36),
        nullable=False,
    )

    target_column: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )

    task_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
    )

    test_size: Mapped[float] = mapped_column(
        Float,
        nullable=False,
    )

    random_state: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    rows_before: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
    )

    duplicate_rows_removed: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
    )

    missing_target_rows_removed: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
    )

    rows_after: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
    )

    train_rows: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
    )

    test_rows: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
    )

    dropped_empty_columns: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
    )

    feature_columns: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
    )

    config: Mapped[dict] = mapped_column(
        JSON,
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    __table_args__ = (
        Index(
            "ix_preprocessing_runs_source",
            "source_dataset_id",
        ),
        Index(
            "ix_preprocessing_runs_created_at",
            "created_at",
        ),
    )
