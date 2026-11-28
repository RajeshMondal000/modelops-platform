
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.auth.manager import RuntimeAuthManager
from app.core.config import settings


auth_manager = RuntimeAuthManager(
    pairing_ttl=settings.pairing_code_ttl_seconds,
    session_ttl=settings.access_token_ttl_seconds,
)

bearer_scheme = HTTPBearer(auto_error=False)


def require_runtime_auth(
    credentials: HTTPAuthorizationCredentials | None = Depends(
        bearer_scheme
    ),
) -> str:

    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Runtime authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = credentials.credentials

    if auth_manager.get_session_ttl(token) is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Runtime session expired or invalid. Pair again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return token
