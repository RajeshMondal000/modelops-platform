
import hashlib
import secrets

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.runtime_device import (
    RuntimeDevice,
    RuntimeRefreshToken,
)


class DeviceCredentialError(RuntimeError):
    pass


class RefreshTokenReplayError(DeviceCredentialError):
    pass


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(
        token.encode("utf-8")
    ).hexdigest()


def create_remembered_device(
    db: Session,
    device_name: str = "Remembered browser",
) -> dict:
    """
    Create a remembered browser device and its first refresh token.

    Only the hash is stored in PostgreSQL.
    """

    now = datetime.now(timezone.utc)

    device_id = str(uuid4())

    refresh_token = secrets.token_urlsafe(48)

    device = RuntimeDevice(
        id=device_id,
        name=device_name[:120],
        created_at=now,
        last_used_at=now,
        expires_at=(
            now
            + timedelta(
                seconds=settings.remembered_device_ttl_seconds
            )
        ),
    )

    token_record = RuntimeRefreshToken(
        id=str(uuid4()),
        device_id=device_id,
        token_hash=hash_refresh_token(refresh_token),
        created_at=now,
    )

    try:

        db.add_all([
            device,
            token_record,
        ])

        db.commit()

    except Exception:

        db.rollback()
        raise

    return {
        "device_id": device_id,
        "refresh_token": refresh_token,
        "refresh_expires_in": (
            settings.remembered_device_ttl_seconds
        ),
    }


def rotate_refresh_token(
    db: Session,
    refresh_token: str,
) -> dict:
    """
    Validate a remembered-device credential and rotate it.

    Reuse of an already-consumed token revokes the complete device.
    The device expiry is extended on successful refresh.
    """

    now = datetime.now(timezone.utc)

    token_hash = hash_refresh_token(refresh_token)

    token_record = db.scalar(
        select(RuntimeRefreshToken)
        .where(
            RuntimeRefreshToken.token_hash == token_hash
        )
        .with_for_update()
    )

    if token_record is None:
        raise DeviceCredentialError(
            "Remembered device credential is invalid or expired."
        )

    device = db.scalar(
        select(RuntimeDevice)
        .where(
            RuntimeDevice.id == token_record.device_id
        )
        .with_for_update()
    )

    if device is None:
        raise DeviceCredentialError(
            "Remembered device no longer exists."
        )

    if token_record.consumed_at is not None:

        # A previously rotated token has been reused.
        # Revoke the entire remembered device.
        if device.revoked_at is None:

            device.revoked_at = now

            db.commit()

        raise RefreshTokenReplayError(
            "Refresh-token reuse detected. "
            "This device has been revoked. Pair again."
        )

    if device.revoked_at is not None:
        raise DeviceCredentialError(
            "Remembered device has been revoked. Pair again."
        )

    expires_at = device.expires_at

    # SQLite may return naive datetimes even when the column is
    # configured with timezone=True.
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(
            tzinfo=timezone.utc
        )

    if now >= expires_at:

        device.revoked_at = now
        db.commit()

        raise DeviceCredentialError(
            "Remembered device expired. Pair again."
        )

    new_refresh_token = secrets.token_urlsafe(48)

    # Mark the previous credential as consumed.
    token_record.consumed_at = now

    # Create the next credential in the rotation chain.
    new_token_record = RuntimeRefreshToken(
        id=str(uuid4()),
        device_id=device.id,
        token_hash=hash_refresh_token(new_refresh_token),
        created_at=now,
    )

    # Extend inactivity-based device expiry.
    device.last_used_at = now

    device.expires_at = (
        now
        + timedelta(
            seconds=settings.remembered_device_ttl_seconds
        )
    )

    # Keep the current token history bounded.
    # Older consumed credentials no longer need replay tracking.
    cutoff = now - timedelta(days=90)

    db.execute(
        delete(RuntimeRefreshToken).where(
            RuntimeRefreshToken.device_id == device.id,
            RuntimeRefreshToken.consumed_at.is_not(None),
            RuntimeRefreshToken.consumed_at < cutoff,
        )
    )

    try:

        db.add(new_token_record)
        db.commit()

    except Exception:

        db.rollback()
        raise

    return {
        "device_id": device.id,
        "refresh_token": new_refresh_token,
        "refresh_expires_in": (
            settings.remembered_device_ttl_seconds
        ),
    }


def revoke_remembered_device(
    db: Session,
    refresh_token: str,
) -> bool:
    """
    Revoke the browser device associated with a refresh token.

    Accepts the latest token or an earlier token from its rotation
    history, allowing logout even if the access token was renewed
    immediately before the disconnect request.
    """

    token_hash = hash_refresh_token(refresh_token)

    token_record = db.scalar(
        select(RuntimeRefreshToken)
        .where(
            RuntimeRefreshToken.token_hash == token_hash
        )
    )

    if token_record is None:
        return False

    device = db.get(
        RuntimeDevice,
        token_record.device_id,
    )

    if device is None:
        return False

    if device.revoked_at is None:

        device.revoked_at = datetime.now(
            timezone.utc
        )

        db.commit()

    return True
