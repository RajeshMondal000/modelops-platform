import logging
import tempfile

from pathlib import Path
from typing import Any

import mlflow
import numpy as np
import pandas as pd

from app.models.dataset import Dataset
from app.models.preprocessing_run import PreprocessingRun

from app.services.preprocessing_artifacts import sha256_file
from app.services.storage import resolve_storage_key
import mlflow.sklearn as mlflow_sklearn


logger = logging.getLogger("modelops.reference")


MAX_REFERENCE_ROWS = 10_000

PREDICTION_COLUMN = "__model_prediction__"


class ReferenceDataError(ValueError):
    """Raised when a model reference dataset cannot be created safely."""


def build_reference_dataframe(
    preprocessing_run: PreprocessingRun,
    reference_dataset: Dataset,
    estimator: Any,
) -> pd.DataFrame:
    """
    Build a reference dataset from the held-out test partition.

    The dataset already contains features transformed by the fitted
    preprocessing pipeline. The target column is deliberately excluded.

    Predictions are generated using the registered estimator so that
    prediction drift can be monitored alongside feature drift.
    """

    feature_columns = preprocessing_run.feature_columns
    target_column = preprocessing_run.target_column

    if not feature_columns:
        raise ReferenceDataError(
            "The preprocessing run contains no feature columns."
        )

    if target_column in feature_columns:
        raise ReferenceDataError(
            "The target column cannot be part of the reference features."
        )

    expected_columns = feature_columns + [target_column]

    if reference_dataset.columns != expected_columns:
        raise ReferenceDataError(
            "The held-out dataset schema does not match "
            "the preprocessing run."
        )

    path = resolve_storage_key(
        reference_dataset.storage_key
    )

    if not path.is_file():
        raise FileNotFoundError(
            "The held-out reference dataset is missing."
        )

    if sha256_file(path) != reference_dataset.sha256:
        raise ReferenceDataError(
            "The held-out reference dataset checksum validation failed."
        )

    try:

        # The preprocessing split is shuffled. Reading a bounded prefix
        # avoids loading an arbitrarily large transformed dataset into RAM.
        dataframe = pd.read_csv(
            path,
            encoding="utf-8-sig",
            low_memory=False,
            nrows=MAX_REFERENCE_ROWS,
        )

    except Exception as exc:

        raise ReferenceDataError(
            "Could not read the held-out reference dataset."
        ) from exc

    if dataframe.empty:
        raise ReferenceDataError(
            "The reference dataset contains no rows."
        )

    if dataframe.columns.tolist() != expected_columns:
        raise ReferenceDataError(
            "The reference CSV columns do not match its metadata."
        )

    features = dataframe[feature_columns].copy()

    for column in feature_columns:

        features[column] = pd.to_numeric(
            features[column],
            errors="coerce",
        )

    features = features.astype("float64")

    if features.isna().any().any():
        raise ReferenceDataError(
            "The reference feature data contains missing values."
        )

    if not np.isfinite(features.to_numpy()).all():
        raise ReferenceDataError(
            "The reference feature data contains non-finite values."
        )

    # Generate predictions with the same registered estimator that
    # will be used for production inference.
    try:

        predictions = estimator.predict(
            features
        )

    except Exception as exc:

        logger.exception(
            "Reference prediction generation failed."
        )

        raise ReferenceDataError(
            "Could not generate predictions for the reference dataset."
        ) from exc

    if len(predictions) != len(features):
        raise ReferenceDataError(
            "The estimator returned an unexpected number of predictions."
        )

    reference = features.copy()

    if preprocessing_run.task_type == "classification":

        # Store labels as strings so Evidently handles this as a
        # categorical distribution rather than a numerical measurement.
        reference[PREDICTION_COLUMN] = [
            str(value)
            for value in predictions
        ]

    elif preprocessing_run.task_type == "regression":

        prediction_values = pd.to_numeric(
            pd.Series(predictions),
            errors="coerce",
        )

        if prediction_values.isna().any():
            raise ReferenceDataError(
                "Regression reference predictions contain invalid values."
            )

        if not np.isfinite(prediction_values.to_numpy(dtype=float)).all():
            raise ReferenceDataError(
                "Regression reference predictions contain non-finite values."
            )

        reference[PREDICTION_COLUMN] = prediction_values.astype(
            "float64"
        )

    else:

        raise ReferenceDataError(
            "Unsupported reference dataset task type."
        )

    return reference


def log_reference_dataframe_artifact(
    reference_dataframe: pd.DataFrame,
) -> dict:
    """
    Log reference.csv into the currently active MLflow run.

    The returned URI and checksum are attached to the corresponding
    registered model version.
    """

    active_run = mlflow.active_run()

    if active_run is None:
        raise RuntimeError(
            "A reference artifact requires an active MLflow run."
        )

    with tempfile.TemporaryDirectory(
        prefix="modelops-reference-",
    ) as temporary_directory:

        artifact_path = (
            Path(temporary_directory)
            / "reference.csv"
        )

        reference_dataframe.to_csv(
            artifact_path,
            index=False,
        )

        checksum = sha256_file(
            artifact_path
        )

        mlflow.log_artifact(
            str(artifact_path),
            artifact_path="reference",
        )

    run_id = active_run.info.run_id

    return {
        "artifact_uri": (
            f"runs:/{run_id}/reference/reference.csv"
        ),
        "sha256": checksum,
        "rows": len(reference_dataframe),
        "columns": reference_dataframe.columns.tolist(),
    }