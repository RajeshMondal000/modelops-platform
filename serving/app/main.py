import logging
import math
import os
import re

from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

import mlflow
import numpy as np
import pandas as pd

from fastapi import (
    FastAPI,
    HTTPException,
    Request,
    status,
)

from mlflow import MlflowClient
from mlflow.artifacts import download_artifacts
from mlflow.exceptions import MlflowException
from mlflow.sklearn import load_model as load_sklearn_model

from pydantic import (
    BaseModel,
    Field,
    field_validator,
)

from app.artifacts import (
    PipelineArtifactError,
    load_preprocessor_artifact,
)


logger = logging.getLogger("modelops.serving")


MODEL_NAME_PATTERN = re.compile(
    r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
)

PREPROCESSOR_URI_PATTERN = re.compile(
    r"^runs:/[a-f0-9]{32}/preprocessing/"
    r"[a-f0-9-]{36}\.joblib$"
)

SHA256_PATTERN = re.compile(
    r"^[a-f0-9]{64}$"
)

MAX_PREDICTION_ROWS = 500


# ============================================================
# SETTINGS
# ============================================================

@dataclass(frozen=True)
class ServingSettings:

    model_name: str
    model_version: str
    mlflow_tracking_uri: str

    @classmethod
    def from_env(cls) -> "ServingSettings":

        model_name = os.getenv(
            "MODEL_NAME",
            "",
        ).strip()

        model_version = os.getenv(
            "MODEL_VERSION",
            "",
        ).strip()

        tracking_uri = os.getenv(
            "MLFLOW_TRACKING_URI",
            "http://mlflow:5000",
        ).strip()

        if not MODEL_NAME_PATTERN.fullmatch(model_name):
            raise ValueError(
                "MODEL_NAME is missing or invalid."
            )

        if not re.fullmatch(r"[1-9][0-9]*", model_version):
            raise ValueError(
                "MODEL_VERSION must be a positive integer."
            )

        if not tracking_uri:
            raise ValueError(
                "MLFLOW_TRACKING_URI cannot be empty."
            )

        return cls(
            model_name=model_name,
            model_version=model_version,
            mlflow_tracking_uri=tracking_uri,
        )


# ============================================================
# EXCEPTIONS
# ============================================================

class ServingInitializationError(RuntimeError):
    pass


class PredictionInputError(ValueError):
    pass


class ModelExecutionError(RuntimeError):
    pass


# ============================================================
# REQUEST / RESPONSE SCHEMAS
# ============================================================

class PredictionRequest(BaseModel):

    records: list[dict[str, Any]] = Field(
        min_length=1,
        max_length=MAX_PREDICTION_ROWS,
    )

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

                if (
                    isinstance(value, float)
                    and not math.isfinite(value)
                ):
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

    monitoring: dict[str, Any] | None = None


class ServingHealthResponse(BaseModel):

    status: str
    service: str

    model_name: str
    model_version: str


class ServingMetadataResponse(BaseModel):

    model_name: str
    model_version: str

    task_type: str
    target_column: str

    input_feature_columns: list[str]
    numeric_columns: list[str]
    categorical_columns: list[str]

# ============================================================
# LOADED MODEL
# ============================================================

@dataclass
class LoadedModelBundle:

    model_name: str
    model_version: str

    model: Any
    artifact: dict[str, Any]

    task_type: str
    target_column: str


# ============================================================
# LOAD REGISTERED MODEL
# ============================================================

def load_serving_bundle(
    settings: ServingSettings,
) -> LoadedModelBundle:
    """
    Load one fixed registered model version.

    The model is selected through environment variables.
    Requests cannot change the model name or version.
    """

    logger.info(
        "Initializing serving for model %s version %s",
        settings.model_name,
        settings.model_version,
    )

    mlflow.set_tracking_uri(
        settings.mlflow_tracking_uri
    )

    mlflow.set_registry_uri(
        settings.mlflow_tracking_uri
    )

    client = MlflowClient()

    try:

        model_version = client.get_model_version(
            name=settings.model_name,
            version=settings.model_version,
        )

    except MlflowException as exc:

        message = str(exc).lower()
        error_code = str(
            getattr(exc, "error_code", "")
        )

        if (
            "RESOURCE_DOES_NOT_EXIST" in error_code
            or "does not exist" in message
            or "not found" in message
        ):
            raise ServingInitializationError(
                "The configured registered model version was not found."
            ) from exc

        logger.exception(
            "Could not contact MLflow Model Registry."
        )

        raise ServingInitializationError(
            "Could not retrieve the registered model version. "
            "Check the MLflow server."
        ) from exc

    if model_version.status != "READY":
        raise ServingInitializationError(
            "Only READY model versions can be served. "
            f"Current status: {model_version.status}."
        )

    tags = dict(
        model_version.tags or {}
    )

    if tags.get("modelops.lifecycle_status") == "archived":
        raise ServingInitializationError(
            "Archived model versions cannot be served. "
            "Restore the model version first."
        )

    # ---------------------------------------------
    # Validate model metadata
    # ---------------------------------------------

    task_type = tags.get(
        "modelops.task_type"
    )

    target_column = tags.get(
        "modelops.target_column"
    )

    preprocessing_run_id = tags.get(
        "modelops.preprocessing_run_id"
    )

    preprocessor_uri = tags.get(
        "modelops.preprocessor_artifact_uri"
    )

    expected_sha256 = tags.get(
        "modelops.preprocessor_artifact_sha256"
    )

    if task_type not in {
        "classification",
        "regression",
    }:
        raise ServingInitializationError(
            "The registered model has invalid task metadata."
        )

    if not target_column:
        raise ServingInitializationError(
            "The registered model has no target-column metadata."
        )

    if not preprocessing_run_id:
        raise ServingInitializationError(
            "The registered model has no preprocessing lineage."
        )

    expected_filename = (
        f"{preprocessing_run_id}.joblib"
    )

    if (
        not preprocessor_uri
        or not PREPROCESSOR_URI_PATTERN.fullmatch(preprocessor_uri)
    ):
        raise ServingInitializationError(
            "The preprocessing artifact URI is invalid."
        )

    if not preprocessor_uri.endswith(
        f"/preprocessing/{expected_filename}"
    ):
        raise ServingInitializationError(
            "The preprocessing artifact does not match "
            "the registered model's preprocessing run."
        )

    if (
        not expected_sha256
        or not SHA256_PATTERN.fullmatch(expected_sha256)
    ):
        raise ServingInitializationError(
            "The preprocessing artifact checksum metadata is invalid."
        )

    # ---------------------------------------------
    # Load the fitted preprocessing artifact
    # ---------------------------------------------

    try:

        local_artifact_path = download_artifacts(
            artifact_uri=preprocessor_uri
        )

        artifact = load_preprocessor_artifact(
            path=Path(local_artifact_path),
            expected_sha256=expected_sha256,
        )

    except (
        PipelineArtifactError,
        FileNotFoundError,
    ) as exc:

        raise ServingInitializationError(
            f"The preprocessing artifact could not be loaded: {exc}"
        ) from exc

    except Exception as exc:

        logger.exception(
            "Could not download preprocessing artifact."
        )

        raise ServingInitializationError(
            "Could not retrieve the preprocessing artifact. "
            "Check MLflow and object storage."
        ) from exc

    # ---------------------------------------------
    # Load the registered estimator
    # ---------------------------------------------

    model_uri = (
        f"models:/{settings.model_name}/"
        f"{settings.model_version}"
    )

    try:

        model = load_sklearn_model(
            model_uri
        )

    except Exception as exc:

        logger.exception(
            "Could not load registered model %s version %s.",
            settings.model_name,
            settings.model_version,
        )

        raise ServingInitializationError(
            "The registered estimator could not be loaded."
        ) from exc

    logger.info(
        "Model serving initialized successfully: %s version %s",
        settings.model_name,
        settings.model_version,
    )

    return LoadedModelBundle(
        model_name=settings.model_name,
        model_version=settings.model_version,
        model=model,
        artifact=artifact,
        task_type=task_type,
        target_column=target_column,
    )


# ============================================================
# PREDICTION HELPERS
# ============================================================

def convert_scalar(value):

    if isinstance(value, np.generic):
        return value.item()

    return value


def predict_with_bundle(
    bundle: LoadedModelBundle,
    records: list[dict],
) -> dict:
    """
    Run prediction using the exact fitted preprocessor
    associated with the registered model version.
    """

    artifact = bundle.artifact

    input_columns = artifact[
        "input_feature_columns"
    ]

    numeric_columns = artifact[
        "numeric_columns"
    ]

    categorical_columns = artifact[
        "categorical_columns"
    ]

    output_columns = artifact[
        "feature_columns"
    ]

    dataframe = pd.DataFrame.from_records(
        records
    )

    # ---------------------------------------------
    # Validate input columns
    # ---------------------------------------------

    missing_columns = [
        column
        for column in input_columns
        if column not in dataframe.columns
    ]

    if missing_columns:
        raise PredictionInputError(
            "Input records are missing required features: "
            + ", ".join(missing_columns)
        )

    features = dataframe[input_columns].copy()

    # ---------------------------------------------
    # Apply training-time normalization
    # ---------------------------------------------

    for column in numeric_columns:

        features[column] = pd.to_numeric(
            features[column],
            errors="coerce",
        )

        features[column] = features[column].replace(
            [np.inf, -np.inf],
            np.nan,
        )

    for column in categorical_columns:

        features[column] = (
            features[column]
            .map(
                lambda value: (
                    str(value)
                    if pd.notna(value)
                    else np.nan
                )
            )
            .astype(object)
        )

    # ---------------------------------------------
    # Apply fitted preprocessing
    # ---------------------------------------------

    preprocessor = artifact[
        "preprocessor"
    ]

    try:

        transformed = preprocessor.transform(
            features
        )

    except Exception as exc:

        logger.exception(
            "Preprocessing failed during prediction."
        )

        raise PredictionInputError(
            "The input records could not be transformed "
            "using the saved preprocessing pipeline."
        ) from exc

    actual_output_columns = [
        str(name)
        for name in preprocessor.get_feature_names_out()
    ]

    if actual_output_columns != output_columns:
        raise ModelExecutionError(
            "The preprocessing output feature schema "
            "does not match the registered model metadata."
        )

    if transformed.shape[1] != len(output_columns):
        raise ModelExecutionError(
            "The transformed feature count is invalid."
        )

    if hasattr(transformed, "toarray"):
        transformed = transformed.toarray()

    transformed_features = pd.DataFrame(
        np.asarray(transformed),
        columns=output_columns,
        dtype="float64",
    )

    # ---------------------------------------------
    # Generate predictions
    # ---------------------------------------------

    try:

        predictions = bundle.model.predict(
            transformed_features
        )

        probabilities = None
        classes = None

        if (
            bundle.task_type == "classification"
            and hasattr(bundle.model, "predict_proba")
        ):

            probabilities = bundle.model.predict_proba(
                transformed_features
            )

            classes = getattr(
                bundle.model,
                "classes_",
                None,
            )

    except Exception as exc:

        logger.exception(
            "Model prediction failed for %s version %s.",
            bundle.model_name,
            bundle.model_version,
        )

        raise ModelExecutionError(
            "The registered model could not generate predictions."
        ) from exc

    results = []

    for index, prediction in enumerate(predictions):

        item = {
            "prediction": convert_scalar(prediction),
            "probabilities": None,
        }

        if probabilities is not None and classes is not None:

            item["probabilities"] = {
                str(convert_scalar(class_label)): float(probability)
                for class_label, probability in zip(
                    classes,
                    probabilities[index],
                )
            }

        results.append(item)

    feature_values = transformed_features.to_numpy(dtype="float64")
    feature_rows = [
        [
            float(value) if np.isfinite(value) else None
            for value in row
        ]
        for row in feature_values
    ]

    return {
        "model_name": bundle.model_name,
        "version": bundle.model_version,
        "alias": None,
        "task_type": bundle.task_type,
        "target_column": bundle.target_column,
        "rows_predicted": len(results),
        "predictions": results,
        "monitoring": {
            "feature_columns": output_columns,
            "feature_rows": feature_rows,
        },
    }


# ============================================================
# FASTAPI APPLICATION
# ============================================================

def create_app(
    bundle_loader: Callable[
        [ServingSettings],
        LoadedModelBundle,
    ] = load_serving_bundle,
) -> FastAPI:

    @asynccontextmanager
    async def lifespan(application: FastAPI):

        settings = ServingSettings.from_env()

        application.state.bundle = None

        try:

            application.state.bundle = bundle_loader(
                settings
            )

        except Exception:

            logger.exception(
                "Model-serving initialization failed."
            )

            raise

        yield

        application.state.bundle = None

        logger.info(
            "Model-serving application shut down."
        )

    application = FastAPI(
        title="ModelOps Model Serving",
        version="0.1.0",
        description=(
            "Independent prediction runtime for a fixed "
            "registered MLflow model version."
        ),
        lifespan=lifespan,
    )

    # ---------------------------------------------
    # Root
    # ---------------------------------------------

    @application.get("/")
    def root():

        return {
            "service": "modelops-model-serving",
            "version": "0.1.0",
            "health": "/health/ready",
            "prediction": "/predict",
        }

    # ---------------------------------------------
    # Liveness
    # ---------------------------------------------

    @application.get("/health/live")
    def liveness():

        return {
            "status": "alive",
            "service": "modelops-model-serving",
        }

    # ---------------------------------------------
    # Readiness
    # ---------------------------------------------

    @application.get(
        "/health/ready",
        response_model=ServingHealthResponse,
    )
    def readiness(request: Request):

        bundle = getattr(
            request.app.state,
            "bundle",
            None,
        )

        if bundle is None:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="The model has not been loaded.",
            )

        return ServingHealthResponse(
            status="ready",
            service="modelops-model-serving",
            model_name=bundle.model_name,
            model_version=bundle.model_version,
        )

    @application.get(
        "/metadata",
        response_model=ServingMetadataResponse,
    )
    def model_metadata(request: Request):

        bundle = getattr(
            request.app.state,
            "bundle",
            None,
        )

        if bundle is None:
            raise HTTPException(
                status_code=503,
                detail="The model is not ready.",
            )

        artifact = bundle.artifact

        return ServingMetadataResponse(
            model_name=bundle.model_name,
            model_version=bundle.model_version,
            task_type=bundle.task_type,
            target_column=bundle.target_column,
            input_feature_columns=artifact["input_feature_columns"],
            numeric_columns=artifact["numeric_columns"],
            categorical_columns=artifact["categorical_columns"],
        )

    # ---------------------------------------------
    # Prediction
    # ---------------------------------------------

    @application.post(
        "/predict",
        response_model=PredictionResponse,
    )
    def predict(
        payload: PredictionRequest,
        request: Request,
    ):

        bundle = getattr(
            request.app.state,
            "bundle",
            None,
        )

        if bundle is None:
            raise HTTPException(
                status_code=503,
                detail="The model is not ready for prediction.",
            )

        try:

            return predict_with_bundle(
                bundle=bundle,
                records=payload.records,
            )

        except PredictionInputError as exc:

            raise HTTPException(
                status_code=422,
                detail=str(exc),
            ) from exc

        except ModelExecutionError as exc:

            raise HTTPException(
                status_code=500,
                detail=str(exc),
            ) from exc

    return application


app = create_app()