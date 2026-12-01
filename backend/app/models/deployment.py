from datetime import datetime, timezone

from sqlalchemy import (
    DateTime,
    Index,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Deployment(Base):

    __tablename__ = "deployments"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
    )

    # name_key enforces case-insensitive deployment-name uniqueness.
    name: Mapped[str] = mapped_column(
        String(128),
        nullable=False,
    )

    name_key: Mapped[str] = mapped_column(
        String(128),
        nullable=False,
    )

    model_name: Mapped[str] = mapped_column(
        String(128),
        nullable=False,
    )

    # Keep the version as a string to match MLflow's version representation.
    model_version: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
    )

    model_uri: Mapped[str] = mapped_column(
        String(512),
        nullable=False,
    )

    mlflow_run_id: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
    )

    environment: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
    )
    resource_profile: Mapped[str] = mapped_column(
        String(16),
        default="standard",
        server_default="standard",
        nullable=False,
    )

    # Stage 2A states only. Stage 2B will introduce runtime states.
    status: Mapped[str] = mapped_column(
        String(20),
        default="configured",
        nullable=False,
    )

    description: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )

    stopped_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    last_error: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    __table_args__ = (
        UniqueConstraint(
            "name_key",
            name="uq_deployments_name_key",
        ),

        Index(
            "ix_deployments_model_version",
            "model_name",
            "model_version",
        ),

        Index(
            "ix_deployments_environment_status",
            "environment",
            "status",
        ),

        Index(
            "ix_deployments_created_at",
            "created_at",
        ),
    )