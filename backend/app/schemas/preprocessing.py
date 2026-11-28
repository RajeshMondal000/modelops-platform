
from typing import Literal

from pydantic import BaseModel, Field, model_validator
from datetime import datetime
from pydantic import ConfigDict

from app.schemas.dataset import DatasetResponse

class PreprocessingRequest(BaseModel):

    target_column: str = Field(
        min_length=1,
        max_length=255,
    )

    task_type: Literal[
        "classification",
        "regression",
    ] = "classification"

    test_size: float = Field(
        default=0.2,
        ge=0.1,
        le=0.4,
    )

    random_state: int = Field(
        default=42,
        ge=0,
        le=2_147_483_647,
    )

    # Explicit feature-role overrides.
    ignored_columns: list[str] = Field(default_factory=list)
    numeric_columns: list[str] = Field(default_factory=list)
    categorical_columns: list[str] = Field(default_factory=list)

    numeric_imputation: Literal[
        "mean",
        "median",
        "constant",
    ] = "median"

    numeric_fill_value: float = 0.0

    categorical_imputation: Literal[
        "most_frequent",
        "constant",
    ] = "most_frequent"

    categorical_fill_value: str = "Missing"

    scaling: Literal[
        "none",
        "standard",
        "minmax",
        "robust",
    ] = "standard"

    drop_duplicates: bool = True

    max_categories: int = Field(
        default=50,
        ge=2,
        le=500,
    )

    @model_validator(mode="after")
    def validate_column_roles(self):

        if len(self.ignored_columns) != len(set(self.ignored_columns)):
            raise ValueError("Ignored columns contain duplicates.")

        if len(self.numeric_columns) != len(set(self.numeric_columns)):
            raise ValueError("Numeric columns contain duplicates.")

        if len(self.categorical_columns) != len(set(self.categorical_columns)):
            raise ValueError("Categorical columns contain duplicates.")

        numeric = set(self.numeric_columns)
        categorical = set(self.categorical_columns)
        ignored = set(self.ignored_columns)

        if numeric & categorical:
            raise ValueError(
                "A column cannot be both numeric and categorical."
            )

        if numeric & ignored or categorical & ignored:
            raise ValueError(
                "A column cannot be both ignored and transformed."
            )

        if self.target_column in ignored:
            raise ValueError(
                "The target column cannot be ignored."
            )

        if (
            self.target_column in numeric
            or self.target_column in categorical
        ):
            raise ValueError(
                "The target column must not be included in feature overrides."
            )

        return self


class PreprocessingRunResponse(BaseModel):

    id: str
    source_dataset_id: str

    train_dataset_id: str
    test_dataset_id: str

    target_column: str
    task_type: str

    rows_before: int
    duplicate_rows_removed: int
    missing_target_rows_removed: int
    rows_after: int

    train_rows: int
    test_rows: int

    dropped_empty_columns: list[str]
    feature_columns: list[str]

    config: dict
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PreprocessingRunListResponse(BaseModel):

    items: list[PreprocessingRunResponse]
    total: int


class PipelineTransformResponse(BaseModel):

    run_id: str
    source_dataset_id: str

    transformed_dataset: DatasetResponse

    rows_transformed: int
