from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


ModelName = Literal[
    "logistic_regression",
    "linear_regression",
    "decision_tree",
    "random_forest",
    "extra_trees",
]

SelectionMetric = Literal[
    "accuracy",
    "precision_weighted",
    "recall_weighted",
    "f1_weighted",
    "mae",
    "rmse",
    "r2",
]


class TrainingRequest(BaseModel):

    model_names: list[ModelName] = Field(
        min_length=1,
        max_length=4,
    )

    cv_folds: int = Field(
        default=3,
        ge=2,
        le=5,
    )

    random_state: int = Field(
        default=42,
        ge=0,
    )

    selection_metric: SelectionMetric | None = None

    @field_validator("model_names")
    @classmethod
    def validate_unique_models(cls, value):
        if len(value) != len(set(value)):
            raise ValueError(
                "Duplicate model selections are not allowed."
            )

        return value


class TrainingRunResponse(BaseModel):

    model_config = ConfigDict(from_attributes=True)

    id: str
    preprocessing_run_id: str

    status: str

    config: dict
    results: dict | None

    mlflow_run_id: str | None
    best_model_name: str | None
    model_uri: str | None

    error_message: str | None

    created_at: datetime
    started_at: datetime | None
    completed_at: datetime | None


class TrainingRunListResponse(BaseModel):

    items: list[TrainingRunResponse]

    total: int

    offset: int
    limit: int