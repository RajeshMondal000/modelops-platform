
import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.dependencies import (
    auth_manager,
    require_runtime_auth,
)

from app.auth.manager import RuntimeAuthError
from app.core.config import settings
from app.db.session import get_db

from app.services.runtime_device_service import (
    DeviceCredentialError,
    RefreshTokenReplayError,
    create_remembered_device,
    revoke_remembered_device,
    rotate_refresh_token,
)


logger = logging.getLogger("modelops.auth")

router = APIRouter()


class PairRequest(BaseModel):

    pairing_code: str = Field(
        min_length=10,
        max_length=11,
        description="The local runtime pairing code.",
    )


class RefreshRequest(BaseModel):

    refresh_token: str = Field(
        min_length=32,
        max_length=200,
    )


class DisconnectRequest(BaseModel):

    refresh_token: str | None = Field(
        default=None,
        min_length=32,
        max_length=200,
    )


class PairResponse(BaseModel):

    access_token: str
    token_type: str = "bearer"

    expires_in: int

    refresh_token: str
    refresh_expires_in: int

    device_id: str
    runtime_id: str


class RefreshResponse(BaseModel):

    access_token: str
    token_type: str = "bearer"

    expires_in: int

    refresh_token: str
    refresh_expires_in: int

    device_id: str
    runtime_id: str


def validate_origin(request: Request) -> None:

    origin = request.headers.get("origin")

    if origin not in settings.allowed_origins:

        raise HTTPException(
            status_code=403,
            detail=(
                "This frontend origin is not authorized "
                "to communicate with ModelOps."
            ),
        )


# =====================================================
# INITIAL PAIRING
# =====================================================

@router.post(
    "/pair",
    response_model=PairResponse,
)
async def pair_runtime(
    payload: PairRequest,
    request: Request,
    db: Session = Depends(get_db),
):

    validate_origin(request)

    try:

        # Issue the short-lived access token.
        access_token = auth_manager.create_session(
            payload.pairing_code
        )

    except RuntimeAuthError as exc:

        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.message,
        ) from exc

    try:

        # Create the persistent browser/device credential.
        device = create_remembered_device(
            db=db,
        )

    except Exception as exc:

        auth_manager.revoke_session(
            access_token
        )

        logger.exception(
            "Could not create a remembered runtime device."
        )

        raise HTTPException(
            status_code=503,
            detail=(
                "Runtime pairing succeeded, but the remembered "
                "device could not be saved."
            ),
        ) from exc

    runtime_id = auth_manager.runtime_id

    if runtime_id is None:

        auth_manager.revoke_session(
            access_token
        )

        raise HTTPException(
            status_code=503,
            detail="Runtime has not been initialized.",
        )

    return PairResponse(
        access_token=access_token,
        expires_in=settings.access_token_ttl_seconds,

        refresh_token=device["refresh_token"],
        refresh_expires_in=device["refresh_expires_in"],

        device_id=device["device_id"],
        runtime_id=runtime_id,
    )


# =====================================================
# REFRESH ACCESS TOKEN
# =====================================================

@router.post(
    "/refresh",
    response_model=RefreshResponse,
)
async def refresh_runtime_session(
    payload: RefreshRequest,
    request: Request,
    db: Session = Depends(get_db),
):

    validate_origin(request)

    try:

        device = rotate_refresh_token(
            db=db,
            refresh_token=payload.refresh_token,
        )

    except RefreshTokenReplayError as exc:

        raise HTTPException(
            status_code=401,
            detail=str(exc),
        ) from exc

    except DeviceCredentialError as exc:

        raise HTTPException(
            status_code=401,
            detail=str(exc),
        ) from exc

    try:

        access_token = auth_manager.create_access_session()

    except RuntimeAuthError as exc:

        raise HTTPException(
            status_code=503,
            detail=exc.message,
        ) from exc

    runtime_id = auth_manager.runtime_id

    if runtime_id is None:
        raise HTTPException(
            status_code=503,
            detail="Runtime has not been initialized.",
        )

    return RefreshResponse(
        access_token=access_token,
        expires_in=settings.access_token_ttl_seconds,

        refresh_token=device["refresh_token"],
        refresh_expires_in=device["refresh_expires_in"],

        device_id=device["device_id"],
        runtime_id=runtime_id,
    )


# =====================================================
# VALIDATE ACCESS SESSION
# =====================================================

@router.get("/session")
async def get_session(
    token: str = Depends(require_runtime_auth),
):

    remaining = auth_manager.get_session_ttl(token)

    if remaining is None:

        raise HTTPException(
            status_code=401,
            detail="Session expired.",
        )

    return {
        "authenticated": True,
        "expires_in": remaining,
        "runtime_id": auth_manager.runtime_id,
    }


# =====================================================
# DISCONNECT AND REVOKE REMEMBERED DEVICE
# =====================================================

@router.post("/disconnect")
async def disconnect_runtime(
    request: Request,
    payload: DisconnectRequest | None = None,
    token: str = Depends(require_runtime_auth),
    db: Session = Depends(get_db),
):

    device_revoked = False

    if payload and payload.refresh_token:

        validate_origin(request)

        device_revoked = revoke_remembered_device(
            db=db,
            refresh_token=payload.refresh_token,
        )

    auth_manager.revoke_session(token)

    return {
        "success": True,
        "device_revoked": device_revoked,
        "message": "Runtime session disconnected.",
    }
