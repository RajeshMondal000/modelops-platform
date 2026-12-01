from typing import Literal

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    status,
)

from sqlalchemy.orm import Session

from app.auth.dependencies import require_runtime_auth
from app.db.session import get_db

from app.schemas.deployment import (
    DeploymentCreateRequest,
    DeploymentDeleteResponse,
    DeploymentListResponse,
    DeploymentResponse,
)

from app.services.deployment_service import (
    DeploymentConflictError,
    DeploymentNotFoundError,
    DeploymentUnavailableError,
    create_deployment as create_deployment_service,
    delete_deployment as delete_deployment_service,
    get_deployment,
    list_deployments,
    stop_deployment as stop_deployment_service,
)


router = APIRouter()


@router.post(
    "",
    response_model=DeploymentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_deployment(
    payload: DeploymentCreateRequest,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    try:

        deployment = create_deployment_service(
            db=db,
            name=payload.name,
            model_name=payload.model_name,
            model_version=payload.model_version,
            environment=payload.environment,
            description=payload.description,
        )

        return DeploymentResponse.model_validate(
            deployment
        )

    except DeploymentConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except DeploymentNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc

    except DeploymentUnavailableError as exc:
        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc

    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc


@router.get(
    "",
    response_model=DeploymentListResponse,
)
def get_deployments(
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),

    model_name: str | None = None,

    environment: Literal[
        "development",
        "staging",
        "production",
    ] | None = None,

    deployment_status: Literal[
        "configured",
        "stopped",
    ] | None = Query(default=None, alias="status"),

    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    result = list_deployments(
        db=db,
        offset=offset,
        limit=limit,
        model_name=model_name,
        environment=environment,
        status=deployment_status,
    )

    return DeploymentListResponse.model_validate(
        result
    )


@router.get(
    "/{deployment_id}",
    response_model=DeploymentResponse,
)
def get_deployment_details(
    deployment_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    try:

        deployment = get_deployment(
            db=db,
            deployment_id=deployment_id,
        )

        return DeploymentResponse.model_validate(
            deployment
        )

    except DeploymentNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc


@router.post(
    "/{deployment_id}/stop",
    response_model=DeploymentResponse,
)
def stop_deployment(
    deployment_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    try:

        deployment = stop_deployment_service(
            db=db,
            deployment_id=deployment_id,
        )

        return DeploymentResponse.model_validate(
            deployment
        )

    except DeploymentConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except DeploymentNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc


@router.delete(
    "/{deployment_id}",
    response_model=DeploymentDeleteResponse,
)
def delete_deployment(
    deployment_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):

    try:

        return delete_deployment_service(
            db=db,
            deployment_id=deployment_id,
        )

    except DeploymentConflictError as exc:
        raise HTTPException(
            status_code=409,
            detail=str(exc),
        ) from exc

    except DeploymentNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail=str(exc),
        ) from exc