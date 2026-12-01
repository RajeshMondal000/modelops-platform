import logging
import re

from functools import lru_cache
from pathlib import Path
from time import perf_counter

import mlflow
from mlflow import MlflowClient
from mlflow.artifacts import download_artifacts
from mlflow.exceptions import MlflowException
from mlflow.sklearn import load_model as load_sklearn_model

import numpy as np
import pandas as pd
from sqlalchemy.orm import Session

from app.core.config import settings
from app.services.monitoring_service import persist_prediction_batch
from app.services.preprocessing_artifacts import (
    PipelineArtifactError,
    load_preprocessor_artifact,
)

logger = logging.getLogger("modelops.inference")


PREPROCESSOR_URI_PATTERN = re.compile(
    r"^runs:/[a-f0-9]{32}/preprocessing/"
    r"[a-f0-9-]{36}\.joblib$"
)

SHA256_PATTERN = re.compile(
    r"^[a-f0-9]{64}$"
)


class InferenceError(RuntimeError):
    pass


class InferenceNotFoundError(InferenceError):
    pass


class InferenceConflictError(InferenceError):
    pass


class InferenceUnavailableError(InferenceError):
    pass


def get_mlflow_client() -> MlflowClient:

    mlflow.set_tracking_uri(
        settings.mlflow_tracking_uri
    )

    mlflow.set_registry_uri(
        settings.mlflow_tracking_uri
    )

    return MlflowClient()


def resolve_model_version(
    model_name: str,
    version: int | None,
    alias: str | None,
):

    client = get_mlflow_client()

    selected_alias = None

    try:

        if version is not None:

            model_version = client.get_model_version(
                name=model_name,
                version=str(version),
            )

        else:

            selected_alias = alias or "champion"

            model_version = client.get_model_version_by_alias(
                name=model_name,
                alias=selected_alias,
            )

    except MlflowException as exc:

        error_code = str(
            getattr(exc, "error_code", "")
        )

        message = str(exc).lower()

        if (
            "RESOURCE_DOES_NOT_EXIST" in error_code
            or "RESOURCE_DOES_NOT_EXIST" in str(exc)
            or "does not exist" in message
            or "not found" in message
        ):
            raise InferenceNotFoundError(
                "The requested registered model or version was not found."
            ) from exc

        logger.exception(
            "Could not resolve model %s version %s",
            model_name,
            version,
        )

        raise InferenceUnavailableError(
            "Could not resolve the registered model version. "
            "Check the MLflow server."
        ) from exc

    if model_version.status != "READY":
        raise InferenceConflictError(
            "The requested model version is not ready for inference."
        )

    tags = dict(
        model_version.tags or {}
    )

    if tags.get("modelops.lifecycle_status") == "archived":
        raise InferenceConflictError(
            "This model version is archived and cannot be used for inference. "
            "Restore it first."
        )

    return model_version, selected_alias


def get_model_inference_metadata(model_version) -> dict:
    version_number = str(model_version.version)
    tags = dict(model_version.tags or {})

    task_type = tags.get("modelops.task_type")
    target_column = tags.get("modelops.target_column")
    preprocessing_run_id = tags.get("modelops.preprocessing_run_id")

    preprocessor_uri = tags.get(
        "modelops.preprocessor_artifact_uri"
    )

    expected_sha256 = tags.get(
        "modelops.preprocessor_artifact_sha256"
    )

    if task_type not in {"classification", "regression"}:
        raise InferenceConflictError(
            "The registered model has invalid task metadata."
        )

    if not target_column:
        raise InferenceConflictError(
            "The registered model has no target-column metadata."
        )

    if not preprocessing_run_id:
        raise InferenceConflictError(
            "The registered model has no preprocessing lineage."
        )

    expected_filename = f"{preprocessing_run_id}.joblib"

    if (
        not preprocessor_uri
        or not PREPROCESSOR_URI_PATTERN.fullmatch(preprocessor_uri)
    ):
        raise InferenceConflictError(
            "The registered model has an invalid preprocessing artifact URI."
        )

    if not preprocessor_uri.endswith(
        f"/preprocessing/{expected_filename}"
    ):
        raise InferenceConflictError(
            "The preprocessing artifact does not match "
            "the registered model's preprocessing run."
        )

    if (
        not expected_sha256
        or not SHA256_PATTERN.fullmatch(expected_sha256)
    ):
        raise InferenceConflictError(
            "The preprocessing artifact checksum metadata is invalid."
        )

    return {
        "version": version_number,
        "task_type": task_type,
        "target_column": target_column,
        "preprocessor_uri": preprocessor_uri,
        "expected_sha256": expected_sha256,
    }


def load_model_bundle_for_version(
    model_name: str,
    model_version,
):
    metadata = get_model_inference_metadata(model_version)

    try:
        return load_model_bundle(
            model_name,
            metadata["version"],
            metadata["preprocessor_uri"],
            metadata["expected_sha256"],
        )

    except PipelineArtifactError as exc:
        raise InferenceConflictError(
            f"The saved preprocessing pipeline is invalid: {exc}"
        ) from exc

    except FileNotFoundError as exc:
        raise InferenceConflictError(
            "The preprocessing artifact could not be found in MLflow."
        ) from exc

    except Exception as exc:
        logger.exception(
            "Could not load model %s version %s",
            model_name,
            metadata["version"],
        )

        raise InferenceUnavailableError(
            "Could not load the registered model or its preprocessing artifact. "
            "Check MLflow and object storage."
        ) from exc


def load_inference_bundle(
    model_name: str,
    version: int,
):
    model_version, _ = resolve_model_version(
        model_name=model_name,
        version=version,
        alias=None,
    )

    return load_model_bundle_for_version(
        model_name,
        model_version,
    )


@lru_cache(maxsize=4)
def load_model_bundle(
    model_name: str,
    version: str,
    preprocessor_uri: str,
    expected_sha256: str,
):
    """
    Load and cache the model and its corresponding preprocessor.

    The cache is keyed by a concrete model version, not by alias.
    An alias can therefore move to another version without returning
    a stale model from the cache.
    """

    mlflow.set_tracking_uri(
        settings.mlflow_tracking_uri
    )

    mlflow.set_registry_uri(
        settings.mlflow_tracking_uri
    )

    model_uri = (
        f"models:/{model_name}/{version}"
    )

    # Load the registered estimator.
    model = load_sklearn_model(
        model_uri
    )

    # Retrieve the fitted preprocessing artifact from MLflow.
    local_artifact_path = download_artifacts(
        artifact_uri=preprocessor_uri
    )

    # Verify integrity and runtime package versions before loading.
    artifact = load_preprocessor_artifact(
        path=Path(local_artifact_path),
        expected_sha256=expected_sha256,
    )

    return model, artifact


def convert_scalar(value):

    if isinstance(value, np.generic):
        return value.item()

    return value


def build_prediction_records(
    model,
    transformed_features: pd.DataFrame,
    task_type: str,
) -> list[dict]:

    predictions = model.predict(
        transformed_features
    )

    probabilities = None
    classes = None

    if (
        task_type == "classification"
        and hasattr(model, "predict_proba")
    ):

        probabilities = model.predict_proba(
            transformed_features
        )

        classes = getattr(
            model,
            "classes_",
            None,
        )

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

    return results


def predict_records(
    model_name: str,
    records: list[dict],
    version: int | None = None,
    alias: str | None = None,
    db: Session | None = None,
    preloaded_bundle: tuple | None = None,
) -> dict:

    started_at = perf_counter()

    # ---------------------------------------------
    # 1. Resolve a concrete model version
    # ---------------------------------------------

    model_version, selected_alias = resolve_model_version(
        model_name=model_name,
        version=version,
        alias=alias,
    )

    version_number = str(
        model_version.version
    )

    metadata = get_model_inference_metadata(model_version)

    task_type = metadata["task_type"]
    target_column = metadata["target_column"]

    if preloaded_bundle is None:
        model, artifact = load_model_bundle_for_version(
            model_name,
            model_version,
        )
    else:
        model, artifact = preloaded_bundle

    # ---------------------------------------------
    # 4. Validate raw input features
    # ---------------------------------------------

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

    missing_columns = [
        column
        for column in input_columns
        if column not in dataframe.columns
    ]

    if missing_columns:
        raise ValueError(
            "Input records are missing required features: "
            + ", ".join(missing_columns)
        )

    # Ignore additional columns such as IDs or target values.
    features = dataframe[input_columns].copy()

    # ---------------------------------------------
    # 5. Apply the same input normalization as training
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
    # 6. Transform without fitting again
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
            "Preprocessing failed during inference."
        )

        raise ValueError(
            "The input records could not be transformed "
            "using the saved preprocessing pipeline."
        ) from exc

    actual_output_columns = [
        str(name)
        for name in preprocessor.get_feature_names_out()
    ]

    if actual_output_columns != output_columns:
        raise InferenceConflictError(
            "The preprocessing output feature schema does not match "
            "the registered model's metadata."
        )

    if transformed.shape[1] != len(output_columns):
        raise InferenceConflictError(
            "The transformed feature count is invalid."
        )

    # The training service loads its prepared CSV data as a
    # pandas DataFrame, so inference uses the same representation.
    if hasattr(transformed, "toarray"):
        transformed = transformed.toarray()

    transformed_features = pd.DataFrame(
        np.asarray(transformed),
        columns=output_columns,
        dtype="float64",
    )

    # ---------------------------------------------
    # 7. Generate predictions
    # ---------------------------------------------

    try:

        prediction_results = build_prediction_records(
            model=model,
            transformed_features=transformed_features,
            task_type=task_type,
        )

    except Exception as exc:

        logger.exception(
            "Prediction failed for model %s version %s",
            model_name,
            version_number,
        )

        raise ValueError(
            "The model could not generate predictions "
            "for the supplied records."
        ) from exc

    # ---------------------------------------------
    # 8. Persist local monitoring telemetry
    # ---------------------------------------------

    if db is not None:

        latency_ms = (
            perf_counter() - started_at
        ) * 1000

        persist_prediction_batch(
            db=db,
            model_name=model_name,
            model_version=version_number,
            alias=selected_alias,
            task_type=task_type,
            target_column=target_column,
            transformed_features=transformed_features,
            prediction_results=prediction_results,
            latency_ms=latency_ms,
        )

    # ---------------------------------------------
    # 9. Return the original API response
    # ---------------------------------------------

    return {
        "model_name": model_name,
        "version": version_number,
        "alias": selected_alias,
        "task_type": task_type,
        "target_column": target_column,
        "rows_predicted": len(prediction_results),
        "predictions": prediction_results,
    }