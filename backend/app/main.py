from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "Local execution runtime for the "
        "ModelOps machine learning platform."
    ),
)

# --------------------------------------
# CORS CONFIGURATION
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
# HEALTH CHECK
# --------------------------------------

@app.get("/api/v1/health", tags=["System"])
async def health_check():

    return {
        "status": "healthy",
        "service": "modelops-runtime",
        "version": settings.app_version,
        "environment": settings.environment,
    }