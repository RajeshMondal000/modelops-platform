from typing import Literal, cast

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    status,
)

import logging
from time import perf_counter

import pandas as pd

from app.services.monitoring_service import persist_prediction_batch

from sqlalchemy.orm import Session

from app.auth.dependencies import require_runtime_auth
from app.db.session import get_db

from app.schemas.deployment import (
    DeploymentCreateRequest,
    DeploymentDeleteResponse,
    DeploymentListResponse,
    DeploymentResponse,
    DeploymentMetricsResponse,
    DeploymentLogsResponse,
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

from app.schemas.deployment import (
    DeploymentPredictionRequest,
    DeploymentPredictionResponse,
    DeploymentHealthResponse,
)

from app.services.deployment_service import (
    start_deployment as start_deployment_service,
    restart_deployment as restart_deployment_service,
)

from app.services.deployment_runtime import deployment_runtime

from app.services.inference_service import (
    InferenceConflictError,
    InferenceNotFoundError,
    InferenceUnavailableError,
    predict_records,
)


router = APIRouter()

DeploymentStatus = Literal[
    "configured",
    "starting",
    "running",
    "stopping",
    "stopped",
    "failed",
]
logger = logging.getLogger("modelops.deployment_routes")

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
            resource_profile=payload.resource_profile,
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
        "starting",
        "running",
        "stopping",
        "stopped",
        "failed",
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
    "/{deployment_id}/start",
    response_model=DeploymentResponse,
)
def start_deployment(
    deployment_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):
    try:
        deployment = start_deployment_service(
            db=db,
            deployment_id=deployment_id,
        )

        return DeploymentResponse.model_validate(deployment)

    except DeploymentConflictError as exc:
        raise HTTPException(409, detail=str(exc)) from exc

    except DeploymentNotFoundError as exc:
        raise HTTPException(404, detail=str(exc)) from exc

    except DeploymentUnavailableError as exc:
        raise HTTPException(503, detail=str(exc)) from exc


@router.post(
    "/{deployment_id}/restart",
    response_model=DeploymentResponse,
)
def restart_deployment(
    deployment_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):
    try:
        deployment = restart_deployment_service(
            db=db,
            deployment_id=deployment_id,
        )

        return DeploymentResponse.model_validate(deployment)

    except DeploymentConflictError as exc:
        raise HTTPException(409, detail=str(exc)) from exc

    except DeploymentNotFoundError as exc:
        raise HTTPException(404, detail=str(exc)) from exc

    except DeploymentUnavailableError as exc:
        raise HTTPException(503, detail=str(exc)) from exc


@router.get(
    "/{deployment_id}/health",
    response_model=DeploymentHealthResponse,
)
def deployment_health(
    deployment_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):
    try:
        deployment = get_deployment(
            db=db,
            deployment_id=deployment_id,
        )

    except DeploymentNotFoundError as exc:
        raise HTTPException(404, detail=str(exc)) from exc

    ready = (
        deployment.status == "running"
        and deployment_runtime.is_active(deployment.id)
    )

    return DeploymentHealthResponse(
        deployment_id=deployment.id,
        status=cast(DeploymentStatus, deployment.status),
        ready=ready,
        endpoint_path=(
            f"/api/v1/deployments/{deployment.id}/predict"
            if ready else None
        ),
    )

@router.get(
    "/{deployment_id}/metrics",
    response_model=DeploymentMetricsResponse,
)
def get_deployment_metrics(
    deployment_id: str,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):
    try:
        deployment = get_deployment(
            db=db,
            deployment_id=deployment_id,
        )
    except DeploymentNotFoundError as exc:
        raise HTTPException(404, detail=str(exc)) from exc

    try:
        metrics = deployment_runtime.get_metrics(
            deployment.id,
        )

    except InferenceNotFoundError:
        # A configured or never-started deployment may not have
        # a serving container yet.
        metrics = {
            "deployment_id": deployment.id,
            "available": False,
            "sampled_at": None,
            "runtime_state": None,
            "health": None,
            "ready": False,
            "resource_profile": deployment.resource_profile,
            "cpu_percent": None,
            "memory_usage_bytes": None,
            "memory_limit_bytes": None,
            "memory_percent": None,
            "pids_current": None,
            "pids_limit": None,
            "network_rx_bytes": None,
            "network_tx_bytes": None,
        }

    except InferenceUnavailableError as exc:
        raise HTTPException(503, detail=str(exc)) from exc

    return DeploymentMetricsResponse.model_validate({
        **metrics,
        "deployment_id": deployment.id,
        "deployment_status": deployment.status,
        "resource_profile": metrics.get(
            "resource_profile",
            deployment.resource_profile,
        ),
    })


@router.get(
    "/{deployment_id}/logs",
    response_model=DeploymentLogsResponse,
)
def get_deployment_logs(
    deployment_id: str,
    tail: int = Query(default=200, ge=1, le=500),
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):
    try:
        deployment = get_deployment(
            db=db,
            deployment_id=deployment_id,
        )
    except DeploymentNotFoundError as exc:
        raise HTTPException(404, detail=str(exc)) from exc

    try:
        logs = deployment_runtime.get_logs(
            deployment.id,
            tail=tail,
        )

    except InferenceNotFoundError:
        # No serving container exists for this deployment.
        logs = {
            "deployment_id": deployment.id,
            "available": False,
            "tail": tail,
            "logs": "",
            "truncated": False,
            "retrieved_at": None,
        }

    except InferenceUnavailableError as exc:
        raise HTTPException(503, detail=str(exc)) from exc

    return DeploymentLogsResponse.model_validate({
        **logs,
        "deployment_id": deployment.id,
        "deployment_status": deployment.status,
    })


@router.post(
    "/{deployment_id}/predict",
    response_model=DeploymentPredictionResponse,
)
def predict_with_deployment(
    deployment_id: str,
    payload: DeploymentPredictionRequest,
    db: Session = Depends(get_db),
    _token: str = Depends(require_runtime_auth),
):
    try:
        deployment = get_deployment(
            db=db,
            deployment_id=deployment_id,
        )

        if deployment.status != "running":
            raise HTTPException(
                status_code=409,
                detail="The deployment is not running.",
            )

        # Reconcile a stale database state before accepting a prediction.
        if not deployment_runtime.is_active(deployment.id):
            deployment = start_deployment_service(
                db=db,
                deployment_id=deployment.id,
            )

        result, latency_ms = deployment_runtime.predict(
            deployment_id=deployment.id,
            records=payload.records,
        )

        # The serving container returns transformed features only for
        # internal monitoring. Never return those fields to the frontend.
        monitoring = result.pop("monitoring", None)
        if isinstance(monitoring, dict):
            feature_columns = monitoring.get("feature_columns")
            feature_rows = monitoring.get("feature_rows")

            if (
                isinstance(feature_columns, list)
                and feature_columns
                and isinstance(feature_rows, list)
                and len(feature_rows) == result.get("rows_predicted")
            ):
                try:
                    transformed_features = pd.DataFrame(
                        feature_rows,
                        columns=feature_columns,
                        dtype="float64",
                    )
                    persist_prediction_batch(
                        db=db,
                        model_name=deployment.model_name,
                        model_version=str(deployment.model_version),
                        alias=None,
                        task_type=result["task_type"],
                        target_column=result["target_column"],
                        transformed_features=transformed_features,
                        prediction_results=result["predictions"],
                        latency_ms=latency_ms,
                    )
                except Exception:
                    # Monitoring must not turn successful inference into failure.
                    logger.exception(
                        "Prediction succeeded, but deployment telemetry could not be persisted for %s.",
                        deployment.id,
                    )
            else:
                logger.warning(
                    "Serving container returned incomplete telemetry for deployment %s.",
                    deployment.id,
                )

        return {
            **result,
            "deployment_id": deployment.id,
            "deployment_name": deployment.name,
        }

    except HTTPException:
        raise

    except DeploymentConflictError as exc:
        raise HTTPException(409, detail=str(exc)) from exc

    except DeploymentNotFoundError as exc:
        raise HTTPException(404, detail=str(exc)) from exc

    except DeploymentUnavailableError as exc:
        raise HTTPException(503, detail=str(exc)) from exc

    except InferenceNotFoundError as exc:
        raise HTTPException(404, detail=str(exc)) from exc

    except InferenceConflictError as exc:
        raise HTTPException(409, detail=str(exc)) from exc

    except InferenceUnavailableError as exc:
        raise HTTPException(503, detail=str(exc)) from exc

    except ValueError as exc:
        raise HTTPException(422, detail=str(exc)) from exc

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
    except DeploymentUnavailableError as exc:
        raise HTTPException(503, detail=str(exc)) from exc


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