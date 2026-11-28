
from fastapi import APIRouter, Depends

from app.auth.dependencies import (
    auth_manager,
    require_runtime_auth,
)
from app.core.config import settings


router = APIRouter()


@router.get("/info")
async def runtime_info(
    token: str = Depends(require_runtime_auth),
):

    return {
        "runtime_id": auth_manager.runtime_id,
        "service": "modelops-runtime",
        "version": settings.app_version,
        "environment": settings.environment,
        "status": "ready",
    }
