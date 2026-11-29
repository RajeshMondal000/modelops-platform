import math

from typing import Any

from pydantic import (
    BaseModel,
    Field,
    field_validator,
    model_validator,
)


class PredictionRequest(BaseModel):

    records: list[dict[str, Any]] = Field(
        min_length=1,
        max_length=500,
    )

    version: int | None = Field(
        default=None,
        ge=1,
    )

    alias: str | None = Field(
        default=None,
        min_length=1,
        max_length=64,
        pattern=r"^[A-Za-z][A-Za-z0-9_-]{0,63}$",
    )

    @model_validator(mode="after")
    def validate_model_selector(self):

        if self.version is not None and self.alias is not None:
            raise ValueError(
                "Specify either a model version or an alias, not both."
            )

        return self

    @field_validator("records")
    @classmethod
    def validate_records(cls, records):

        for index, record in enumerate(records):

            if not record:
                raise ValueError(
                    f"Record {index} is empty."
                )

            for column, value in record.items():

                if not isinstance(column, str):
                    raise ValueError(
                        "Feature names must be strings."
                    )

                if isinstance(value, (dict, list)):
                    raise ValueError(
                        f"Feature '{column}' in record {index} "
                        "must contain a scalar value."
                    )

                if isinstance(value, float) and not math.isfinite(value):
                    raise ValueError(
                        f"Feature '{column}' in record {index} "
                        "contains a non-finite number."
                    )

        return records


class PredictionItem(BaseModel):

    prediction: Any

    probabilities: dict[str, float] | None = None


class PredictionResponse(BaseModel):

    model_name: str
    version: str
    alias: str | None

    task_type: str
    target_column: str

    rows_predicted: int

    predictions: list[PredictionItem]