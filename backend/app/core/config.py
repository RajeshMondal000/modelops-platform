
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):

    app_name: str = "ModelOps Local Runtime"
    app_version: str = "0.1.0"
    environment: str = "development"

    cors_allowed_origins: str = (
        "http://127.0.0.1:5173,"
        "http://localhost:5173"
    )

    pairing_code_ttl_seconds: int = 600
    access_token_ttl_seconds: int = 43200

    # Database
    database_url: str = "sqlite:///./modelops.db"

    # Dataset storage
    dataset_storage_path: Path = Path(
        "data/uploads/datasets"
    )

    # Experiment tracking
    mlflow_tracking_uri: str = "http://localhost:5000"

    # Model monitoring
    monitoring_retention_days: int = Field(
        default=30,
        ge=1,
        le=3650,
    )

    # Background job queue
    celery_broker_url: str = (
        "amqp://guest:guest@localhost:5672//"
    )

    max_dataset_size_mb: int = Field(
        default=100,
        gt=0,
    )

    model_config = SettingsConfigDict(
        extra="ignore",
        case_sensitive=False,
    )

    remembered_device_ttl_seconds: int = Field(
        default=2592000,
        ge=3600,
        le=31536000,
    )

    max_active_deployments: int = Field(
        default=4,
        ge=1,
        le=32,
    )

    @property
    def allowed_origins(self) -> list[str]:
        return [
            origin.strip()
            for origin in self.cors_allowed_origins.split(",")
            if origin.strip()
        ]


settings = Settings()
