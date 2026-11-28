
from datetime import datetime

from pydantic import BaseModel, ConfigDict


class DatasetResponse(BaseModel):

    model_config = ConfigDict(from_attributes=True)

    id: str
    filename: str
    file_format: str
    size_bytes: int
    sha256: str
    row_count: int
    columns: list[str]
    created_at: datetime


class DatasetListResponse(BaseModel):

    items: list[DatasetResponse]
    total: int
    offset: int
    limit: int


class DatasetPreviewResponse(BaseModel):

    dataset_id: str
    filename: str
    columns: list[str]
    rows: list[list[str]]
    total_rows: int
    returned_rows: int
    has_more: bool


class DatasetDeleteResponse(BaseModel):

    success: bool
    dataset_id: str
    message: str
