import hmac
import logging
from contextlib import asynccontextmanager
from uuid import UUID

from fastapi import (
    Depends,
    FastAPI,
    Header,
    HTTPException,
    Query,
    status,
)
from app import config
from app.docker_engine import DockerEngineClient
from app.schemas import (
    ControllerMessage,
    CreateServingContainerRequest,
    ServingContainerListResponse,
    ServingContainerResponse,
    ServingContainerMetricsResponse,
    ServingContainerLogsResponse,
)
from app.service import (
    ControllerConflictError,
    ControllerNotFoundError,
    ControllerUnavailableError,
    create_container,
    delete_container,
    get_container,
    list_containers,
    restart_container,
    start_container,
    stop_container,
    get_container_metrics,
    get_container_logs,
)


logger = logging.getLogger("modelops.serving_controller")


def _translate_error(exc: Exception) -> HTTPException:
    if isinstance(exc, ControllerNotFoundError):
        return HTTPException(status_code=404, detail=str(exc))
    if isinstance(exc, ControllerConflictError):
        return HTTPException(status_code=409, detail=str(exc))
    if isinstance(exc, ControllerUnavailableError):
        logger.warning("Serving controller Docker operation failed: %s", exc)
        return HTTPException(
            status_code=503,
            detail="The Docker serving runtime is unavailable. Check controller and Docker guard logs.",
        )
    logger.exception("Unexpected serving controller error")
    return HTTPException(status_code=500, detail="Serving controller operation failed.")


def create_app(
    engine_client: DockerEngineClient | None = None,
    controller_token: str | None = None,
) -> FastAPI:
    token = config.SERVING_CONTROLLER_TOKEN if controller_token is None else controller_token

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if engine_client is None:
            engine = DockerEngineClient(config.DOCKER_API_URL)
            try:
                await engine.connect()
            except Exception as exc:
                logger.exception("Could not connect to the Docker API guard")
                raise RuntimeError("Docker API guard connection failed.") from exc
            app.state.engine = engine
        else:
            app.state.engine = engine_client
            if not getattr(engine_client, "connected", True):
                await engine_client.connect()
        yield
        if engine_client is None:
            await app.state.engine.close()

    app = FastAPI(
        title="ModelOps Serving Controller",
        version="0.1.0",
        description="Internal lifecycle controller for isolated ModelOps serving containers.",
        lifespan=lifespan,
    )
    app.state.controller_token = token

    def require_token(
        x_modelops_controller_token: str | None = Header(
            default=None,
            alias="X-ModelOps-Controller-Token",
        ),
    ) -> None:
        expected = app.state.controller_token
        if not expected:
            raise HTTPException(503, detail="Controller token is not configured.")
        if not x_modelops_controller_token or not hmac.compare_digest(
            x_modelops_controller_token,
            expected,
        ):
            raise HTTPException(401, detail="Invalid controller credentials.")

    @app.get("/health/live", tags=["Health"])
    async def health_live():
        return {"status": "alive", "service": "serving-controller"}

    @app.get("/health/ready", tags=["Health"])
    async def health_ready():
        engine = getattr(app.state, "engine", None)
        if engine is None or not getattr(engine, "connected", True):
            raise HTTPException(503, detail="Docker API guard is not ready.")
        return {"status": "ready", "service": "serving-controller"}

    @app.post(
        "/v1/deployments",
        response_model=ServingContainerResponse,
        status_code=status.HTTP_201_CREATED,
        dependencies=[Depends(require_token)],
        tags=["Serving Containers"],
    )
    async def create_deployment_container(payload: CreateServingContainerRequest):
        try:
            return await create_container(
                app.state.engine,
                payload.deployment_id,
                payload.model_name,
                payload.model_version,
                payload.resource_profile,
            )
        except Exception as exc:
            raise _translate_error(exc) from exc

    @app.get(
        "/v1/deployments",
        response_model=ServingContainerListResponse,
        dependencies=[Depends(require_token)],
        tags=["Serving Containers"],
    )
    async def get_deployment_containers():
        try:
            items = await list_containers(app.state.engine)
            return {"items": items, "total": len(items)}
        except Exception as exc:
            raise _translate_error(exc) from exc

    @app.get(
        "/v1/deployments/{deployment_id}",
        response_model=ServingContainerResponse,
        dependencies=[Depends(require_token)],
        tags=["Serving Containers"],
    )
    async def get_deployment_container(deployment_id: UUID):
        try:
            return await get_container(app.state.engine, deployment_id)
        except Exception as exc:
            raise _translate_error(exc) from exc

    @app.get(
        "/v1/deployments/{deployment_id}/metrics",
        response_model=ServingContainerMetricsResponse,
        dependencies=[Depends(require_token)],
        tags=["Observability"],
    )
    async def get_deployment_metrics(deployment_id: UUID):
        try:
            return await get_container_metrics(
                app.state.engine,
                deployment_id,
            )
        except Exception as exc:
            raise _translate_error(exc) from exc

    @app.get(
        "/v1/deployments/{deployment_id}/logs",
        response_model=ServingContainerLogsResponse,
        dependencies=[Depends(require_token)],
        tags=["Observability"],
    )
    async def get_deployment_logs(
        deployment_id: UUID,
        tail: int = Query(default=200, ge=1, le=500),
    ):
        try:
            return await get_container_logs(
                app.state.engine,
                deployment_id,
                tail=tail,
            )
        except Exception as exc:
            raise _translate_error(exc) from exc

    @app.post(
        "/v1/deployments/{deployment_id}/start",
        response_model=ServingContainerResponse,
        dependencies=[Depends(require_token)],
        tags=["Serving Containers"],
    )
    async def start_deployment_container(deployment_id: UUID):
        try:
            return await start_container(app.state.engine, deployment_id)
        except Exception as exc:
            raise _translate_error(exc) from exc

    @app.post(
        "/v1/deployments/{deployment_id}/stop",
        response_model=ServingContainerResponse,
        dependencies=[Depends(require_token)],
        tags=["Serving Containers"],
    )
    async def stop_deployment_container(deployment_id: UUID):
        try:
            return await stop_container(app.state.engine, deployment_id)
        except Exception as exc:
            raise _translate_error(exc) from exc

    @app.post(
        "/v1/deployments/{deployment_id}/restart",
        response_model=ServingContainerResponse,
        dependencies=[Depends(require_token)],
        tags=["Serving Containers"],
    )
    async def restart_deployment_container(deployment_id: UUID):
        try:
            return await restart_container(app.state.engine, deployment_id)
        except Exception as exc:
            raise _translate_error(exc) from exc

    @app.delete(
        "/v1/deployments/{deployment_id}",
        response_model=ControllerMessage,
        dependencies=[Depends(require_token)],
        tags=["Serving Containers"],
    )
    async def delete_deployment_container(deployment_id: UUID):
        try:
            await delete_container(app.state.engine, deployment_id)
            return {
                "success": True,
                "message": "Serving container removed.",
                "deployment_id": str(deployment_id),
            }
        except Exception as exc:
            raise _translate_error(exc) from exc

    return app


app = create_app()
