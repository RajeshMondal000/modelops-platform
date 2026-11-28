
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from app.auth.dependencies import (
    auth_manager,
    require_runtime_auth,
)
from app.auth.manager import RuntimeAuthError
from app.core.config import settings


router = APIRouter()


class PairRequest(BaseModel):
    pairing_code: str = Field(
        min_length=10,
        max_length=11,
        description="The local runtime pairing code.",
    )


class PairResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    runtime_id: str


def validate_origin(request: Request) -> None:

    origin = request.headers.get("origin")

    if origin not in settings.allowed_origins:
        raise HTTPException(
            status_code=403,
            detail="This frontend origin is not authorized to pair with ModelOps.",
        )


@router.post("/pair", response_model=PairResponse)
async def pair_runtime(
    payload: PairRequest,
    request: Request,
):

    # Pairing must originate from an explicitly allowed frontend.
    validate_origin(request)

    try:
        token = auth_manager.create_session(
            payload.pairing_code
        )

    except RuntimeAuthError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.message,
        ) from exc

    if auth_manager.runtime_id is None:
        raise HTTPException(
            status_code=503,
            detail="Runtime has not been initialized.",
        )

    return PairResponse(
        access_token=token,
        expires_in=settings.access_token_ttl_seconds,
        runtime_id=auth_manager.runtime_id,
    )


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


@router.post("/disconnect")
async def disconnect_runtime(
    token: str = Depends(require_runtime_auth),
):

    auth_manager.revoke_session(token)

    return {
        "success": True,
        "message": "Runtime session disconnected.",
    }
