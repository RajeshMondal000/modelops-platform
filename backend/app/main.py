
import logging

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.auth import router as auth_router
from app.api.routes.runtime import router as runtime_router

from app.auth.dependencies import auth_manager
from app.core.config import settings


logger = logging.getLogger("modelops.runtime")


@asynccontextmanager
async def lifespan(app: FastAPI):

    # Generate a fresh pairing code every time the runtime starts.
    pairing_code = auth_manager.start()

    logger.warning("=" * 55)
    logger.warning("MODEL OPS LOCAL RUNTIME STARTED")
    logger.warning("Pairing code: %s", pairing_code)
    logger.warning(
        "Pairing code expires in %s seconds.",
        settings.pairing_code_ttl_seconds,
    )
    logger.warning(
        "Retrieve it using: docker compose logs api"
    )
    logger.warning("=" * 55)

    yield

    # Clear active sessions when the runtime shuts down.
    auth_manager.stop()

    logger.info("ModelOps runtime stopped.")


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="Local execution runtime for ModelOps.",
    lifespan=lifespan,
)


# --------------------------------------
# CORS
# --------------------------------------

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


# --------------------------------------
# ROUTERS
# --------------------------------------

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


# --------------------------------------
# ROOT
# --------------------------------------

@app.get("/", include_in_schema=False)
async def root():

    return {
        "message": "ModelOps Local Runtime",
        "version": settings.app_version,
        "documentation": "/docs",
    }


# --------------------------------------
# HEALTH
# --------------------------------------

@app.get("/api/v1/health", tags=["System"])
async def health_check():

    return {
        "status": "healthy",
        "service": "modelops-runtime",
        "version": settings.app_version,
        "environment": settings.environment,
    }
