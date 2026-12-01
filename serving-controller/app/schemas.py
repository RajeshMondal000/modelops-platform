from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


MODEL_NAME_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"

ResourceProfile = Literal["small", "standard", "large"]
class CreateServingContainerRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    deployment_id: UUID
    model_name: str = Field(min_length=1, max_length=128, pattern=MODEL_NAME_PATTERN)
    model_version: int = Field(ge=1)
    resource_profile: ResourceProfile = "standard"


class ServingContainerResponse(BaseModel):
    deployment_id: str
    container_name: str
    container_id: str
    image: str
    model_name: str
    model_version: str
    state: str
    health: str | None = None
    ready: bool
    exit_code: int | None = None
    created_at: str | None = None
    started_at: str | None = None
    endpoint: str
    resource_profile: str = "standard"
    memory_limit_bytes: int = 1024 * 1024 * 1024
    cpu_limit_nanos: int = 1_000_000_000
    pids_limit: int = 128


class ServingContainerListResponse(BaseModel):
    items: list[ServingContainerResponse]
    total: int


class ControllerMessage(BaseModel):
    success: bool
    message: str
    deployment_id: str
