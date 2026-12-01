
import logging

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.auth import router as auth_router
from app.api.routes.datasets import router as datasets_router
from app.api.routes.runtime import router as runtime_router

from app.auth.dependencies import auth_manager
from app.core.config import settings
from app.db.session import (initialize_database, SessionLocal, )
from app.services.storage import ensure_dataset_directory
from app.api.routes.training import router as training_router
from app.api.routes.inference import router as inference_router
from app.api.routes.registry import router as registry_router

from app.api.routes.preprocessing import router as preprocessing_router
from app.api.routes.monitoring import router as monitoring_router

from app.api.routes.deployments import router as deployments_router
from app.services.deployment_service import (
    recover_deployment_runtimes,
)

logger = logging.getLogger("modelops.runtime")


@asynccontextmanager
async def lifespan(app: FastAPI):

    # Initialize persistent dataset metadata and file storage.
    initialize_database()
    ensure_dataset_directory()

    with SessionLocal() as db:
        recovery_result = recover_deployment_runtimes(db)

    logger.info(
        "Deployment runtime recovery: %s",
        recovery_result,
    )

    # Generate a fresh pairing code every time the runtime starts.
    pairing_code = auth_manager.start()

    logger.warning("=" * 55)
    logger.warning("MODEL OPS LOCAL RUNTIME STARTED")
    logger.warning("Pairing code: %s", pairing_code)
    logger.warning(
        "Pairing code expires in %s seconds.",
        settings.pairing_code_ttl_seconds,
    )
    logger.warning("Retrieve it using: docker compose logs api")
    logger.warning("=" * 55)

    yield

    auth_manager.stop()

    logger.info("ModelOps runtime stopped.")


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="Local execution runtime for ModelOps.",
    lifespan=lifespan,
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=False,
    allow_methods=[
        "GET",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
        "OPTIONS",
    ],
    allow_headers=[
        "Accept",
        "Authorization",
        "Content-Type",
        "X-Request-ID",
        "X-ModelOps-Client-Version",
    ],
    expose_headers=[
        "Content-Disposition",
        "X-Request-ID",
    ],
    max_age=600,
)


app.include_router(
    auth_router,
    prefix="/api/v1/auth",
    tags=["Authentication"],
)

app.include_router(
    runtime_router,
    prefix="/api/v1/runtime",
    tags=["Runtime"],
)

app.include_router(
    datasets_router,
    prefix="/api/v1/datasets",
    tags=["Datasets"],
)

app.include_router(
    preprocessing_router,
    prefix="/api/v1/preprocessing",
    tags=["Preprocessing"],
)

app.include_router(
    training_router,
    prefix="/api/v1/training",
    tags=["Model Training"],
)

app.include_router(
    registry_router,
    prefix="/api/v1/registry",
    tags=["Model Registry"],
)

app.include_router(
    inference_router,
    prefix="/api/v1/inference",
    tags=["Model Inference"],
)

app.include_router(
    monitoring_router,
    prefix="/api/v1/monitoring",
    tags=["Model Monitoring"],
)

app.include_router(
    deployments_router,
    prefix="/api/v1/deployments",
    tags=["Deployments"],
)

@app.get("/", include_in_schema=False)
async def root():

    return {
        "message": "ModelOps Local Runtime",
        "version": settings.app_version,
        "documentation": "/docs",
    }


@app.get("/api/v1/health", tags=["System"])
async def health_check():

    return {
        "status": "healthy",
        "service": "modelops-runtime",
        "version": settings.app_version,
        "environment": settings.environment,
    }