
from datetime import datetime, timezone

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Index,
    String,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class RuntimeDevice(Base):

    __tablename__ = "runtime_devices"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
    )

    name: Mapped[str] = mapped_column(
        String(120),
        nullable=False,
        default="Remembered browser",
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )

    last_used_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )

    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )

    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    __table_args__ = (
        Index(
            "ix_runtime_devices_expires_at",
            "expires_at",
        ),
    )


class RuntimeRefreshToken(Base):

    __tablename__ = "runtime_refresh_tokens"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
    )

    device_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "runtime_devices.id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )

    # Only the SHA-256 hash is stored. Never persist the raw token.
    token_hash: Mapped[str] = mapped_column(
        String(64),
        unique=True,
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )

    consumed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    __table_args__ = (
        Index(
            "ix_runtime_refresh_tokens_device",
            "device_id",
        ),
    )
