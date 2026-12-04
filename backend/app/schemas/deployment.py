from datetime import datetime
from typing import Literal
from typing import Any
from pydantic import computed_field, field_validator

from app.schemas.inference import PredictionRequest, PredictionResponse

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
)


DeploymentEnvironment = Literal[
    "development",
    "staging",
    "production",
]

DeploymentStatus = Literal[
    "configured",
    "starting",
    "running",
    "stopping",
    "stopped",
    "failed",
]

DeploymentResourceProfile = Literal[
    "small",
    "standard",
    "large",
]


class DeploymentCreateRequest(BaseModel):

    name: str = Field(
        min_length=1,
        max_length=128,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$",
    )

    model_name: str = Field(
        min_length=1,
        max_length=128,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$",
    )

    model_version: int = Field(
        ge=1,
    )

    environment: DeploymentEnvironment = "development"

    resource_profile: DeploymentResourceProfile = "standard"

    description: str | None = Field(
        default=None,
        max_length=2000,
    )


class DeploymentResponse(BaseModel):

    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str

    model_name: str
    model_version: str

    model_uri: str
    mlflow_run_id: str | None

    environment: DeploymentEnvironment
    status: DeploymentStatus

    description: str | None

    resource_profile: DeploymentResourceProfile

    created_at: datetime
    updated_at: datetime
    started_at: datetime | None
    stopped_at: datetime | None
    last_error: str | None

    @computed_field
    @property
    def endpoint_path(self) -> str | None:
        if self.status != "running":
            return None

        return f"/api/v1/deployments/{self.id}/predict"

class DeploymentPredictionRequest(BaseModel):

    records: list[dict[str, Any]] = Field(
        min_length=1,
        max_length=500,
    )

    @field_validator("records")
    @classmethod
    def validate_records(cls, records):
        # Reuse the existing inference request validation.
        return PredictionRequest(records=records).records


class DeploymentPredictionResponse(PredictionResponse):

    deployment_id: str
    deployment_name: str


class DeploymentHealthResponse(BaseModel):

    deployment_id: str
    status: DeploymentStatus
    ready: bool
    endpoint_path: str | None

class DeploymentListResponse(BaseModel):

    items: list[DeploymentResponse]

    total: int
    offset: int
    limit: int


class DeploymentDeleteResponse(BaseModel):

    success: bool
    deployment_id: str
    message: str

class DeploymentMetricsResponse(BaseModel):
    deployment_id: str
    deployment_status: DeploymentStatus

    available: bool

    sampled_at: str | None = None
    runtime_state: str | None = None
    health: str | None = None
    ready: bool = False

    resource_profile: DeploymentResourceProfile

    cpu_percent: float | None = None

    memory_usage_bytes: int | None = None
    memory_limit_bytes: int | None = None
    memory_percent: float | None = None

    pids_current: int | None = None
    pids_limit: int | None = None

    network_rx_bytes: int | None = None
    network_tx_bytes: int | None = None

    container_name: str | None = None
    container_id: str | None = None
    image: str | None = None

    container_created_at: str | None = None
    container_started_at: str | None = None
    container_exit_code: int | None = None

    cpu_limit_nanos: int | None = None


class DeploymentLogsResponse(BaseModel):
    deployment_id: str
    deployment_status: DeploymentStatus

    available: bool
    tail: int

    logs: str
    truncated: bool

    retrieved_at: str | None = None