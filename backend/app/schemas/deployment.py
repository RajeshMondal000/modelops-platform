from datetime import datetime
from typing import Literal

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
    "stopped",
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

    description: str | None = Field(
        default=None,
        max_length=2000,
    )


class DeploymentResponse(BaseModel):

    model_config = ConfigDict(
        from_attributes=True,
    )

    id: str

    name: str

    model_name: str
    model_version: str

    model_uri: str
    mlflow_run_id: str | None

    environment: DeploymentEnvironment
    status: DeploymentStatus

    description: str | None

    created_at: datetime
    updated_at: datetime
    stopped_at: datetime | None


class DeploymentListResponse(BaseModel):

    items: list[DeploymentResponse]

    total: int
    offset: int
    limit: int


class DeploymentDeleteResponse(BaseModel):

    success: bool
    deployment_id: str
    message: str