import json
import logging
import re

from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, cast
from uuid import uuid4

import mlflow
import numpy as np
import pandas as pd

from evidently import Report
from evidently.presets import DataDriftPreset
from mlflow import MlflowClient
from mlflow.artifacts import download_artifacts
from mlflow.exceptions import MlflowException
from mlflow.sklearn import load_model as load_sklearn_model
from sqlalchemy import delete, desc, func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.dataset import Dataset
from app.models.inference_batch import InferenceBatch
from app.models.monitoring_report import MonitoringReport
from app.models.preprocessing_run import PreprocessingRun
from app.models.training_run import TrainingRun
from app.services.preprocessing_artifacts import (
    PipelineArtifactError,
    load_preprocessor_artifact,
    sha256_file,
)
from app.services.reference_service import (
    PREDICTION_COLUMN,
    ReferenceDataError,
    build_reference_dataframe,
    log_reference_dataframe_artifact,
)


logger = logging.getLogger("modelops.drift")


# ---------------------------------------------
# CONFIGURATION
# ---------------------------------------------

REFERENCE_URI_PATTERN = re.compile(
    r"^runs:/[a-f0-9]{32}/reference/reference\.csv$"
)

SHA256_PATTERN = re.compile(
    r"^[a-f0-9]{64}$"
)

PREPROCESSOR_URI_PATTERN = re.compile(
    r"^runs:/[a-f0-9]{32}/preprocessing/"
    r"[a-f0-9-]{36}\.joblib$"
)

PSI_THRESHOLD = 0.1

DRIFT_SHARE_THRESHOLD = 0.5

MIN_DRIFT_ROWS = 30

MAX_CURRENT_ROWS = 5000

MAX_MONITORING_BATCHES = 100


# ---------------------------------------------
# TYPE-AWARE DRIFT CONFIGURATION
# ---------------------------------------------

# Numeric features with integer values and at most this many
# combined unique values are treated as discrete/count features.
MAX_DISCRETE_NUMERIC_CATEGORIES = 20

# Tolerance for identifying integer-valued features after
# reversing the saved preprocessing scaler.
INTEGER_TOLERANCE = 1e-6

# Additive smoothing for categorical PSI.
# Prevents zero-frequency categories from producing infinite PSI.
PSI_SMOOTHING_ALPHA = 0.5


# ---------------------------------------------
# ERRORS
# ---------------------------------------------

class MonitoringError(RuntimeError):
    pass


class MonitoringNotFoundError(MonitoringError):
    pass


class MonitoringConflictError(MonitoringError):
    pass


class MonitoringUnavailableError(MonitoringError):
    pass


# ---------------------------------------------
# PREPROCESSOR & FEATURE RESTORATION
# ---------------------------------------------

def load_monitoring_preprocessor(model_version) -> dict:
    """
    Load the exact preprocessing artifact associated with a model version.

    Verifies its checksum and runtime compatibility before loading.
    """

    tags = dict(model_version.tags or {})

    artifact_uri = tags.get(
        "modelops.preprocessor_artifact_uri"
    )

    expected_sha256 = tags.get(
        "modelops.preprocessor_artifact_sha256"
    )

    if (
        not artifact_uri
        or not PREPROCESSOR_URI_PATTERN.fullmatch(artifact_uri)
    ):
        raise MonitoringConflictError(
            "The registered model has an invalid preprocessing artifact URI."
        )

    if (
        not expected_sha256
        or not SHA256_PATTERN.fullmatch(expected_sha256)
    ):
        raise MonitoringConflictError(
            "The preprocessing artifact checksum metadata is invalid."
        )

    try:

        local_path = download_artifacts(
            artifact_uri=artifact_uri
        )

        return load_preprocessor_artifact(
            path=Path(local_path),
            expected_sha256=expected_sha256,
        )

    except PipelineArtifactError as exc:

        raise MonitoringConflictError(
            f"The saved preprocessing artifact is invalid: {exc}"
        ) from exc

    except Exception as exc:

        logger.exception(
            "Could not load the monitoring preprocessing artifact."
        )

        raise MonitoringUnavailableError(
            "Could not load the saved preprocessing artifact from MLflow."
        ) from exc


def restore_numeric_features(
    dataframe: pd.DataFrame,
    preprocessing_artifact: dict,
) -> pd.DataFrame:
    """
    Reverse the numerical scaler transformation.

    This operates on a copy and does not modify the original
    monitoring reference or inference dataframe.
    """

    numeric_columns = preprocessing_artifact.get(
        "numeric_columns",
        [],
    )

    if not numeric_columns:
        return dataframe.copy()

    missing_columns = [
        column
        for column in numeric_columns
        if column not in dataframe.columns
    ]

    if missing_columns:
        raise MonitoringConflictError(
            "The transformed monitoring data does not contain "
            f"the expected numerical columns: {missing_columns}"
        )

    preprocessor = preprocessing_artifact.get(
        "preprocessor"
    )

    if preprocessor is None:
        raise MonitoringConflictError(
            "The saved preprocessing artifact contains no preprocessor."
        )

    numeric_pipeline = (
        preprocessor.named_transformers_.get("numeric")
    )

    if numeric_pipeline is None or isinstance(
        numeric_pipeline,
        str,
    ):
        raise MonitoringConflictError(
            "The saved preprocessing artifact has no numerical pipeline."
        )

    scaler = numeric_pipeline.named_steps.get(
        "scaler"
    )

    result = dataframe.copy()

    numeric_values = result[
        numeric_columns
    ].to_numpy(dtype="float64")

    # Reverse StandardScaler, MinMaxScaler, RobustScaler, etc.
    if scaler is not None and scaler != "passthrough":

        if not hasattr(scaler, "inverse_transform"):
            raise MonitoringConflictError(
                "The saved numerical scaler does not support inverse_transform."
            )

        numeric_values = scaler.inverse_transform(
            numeric_values
        )

    if not np.isfinite(numeric_values).all():
        raise MonitoringConflictError(
            "Restored numerical monitoring features contain "
            "non-finite values."
        )

    result.loc[:, numeric_columns] = numeric_values

    return result


def identify_discrete_numeric_columns(
    reference_dataframe: pd.DataFrame,
    current_dataframe: pd.DataFrame,
    numeric_columns: list[str],
) -> list[str]:
    """
    Identify low-cardinality, integer-valued numerical features.

    These features are treated as categorical distributions during
    drift analysis rather than as continuous measurements.
    """

    discrete_columns = []

    for column in numeric_columns:

        reference_values = pd.to_numeric(
            reference_dataframe[column],
            errors="coerce",
        ).dropna().to_numpy(dtype="float64")

        current_values = pd.to_numeric(
            current_dataframe[column],
            errors="coerce",
        ).dropna().to_numpy(dtype="float64")

        if (
            len(reference_values) == 0
            or len(current_values) == 0
        ):
            continue

        combined_values = np.concatenate([
            reference_values,
            current_values,
        ])

        rounded_values = np.rint(
            combined_values
        )

        integer_valued = np.all(
            np.abs(combined_values - rounded_values)
            <= INTEGER_TOLERANCE
        )

        if not integer_valued:
            continue

        unique_count = len(
            np.unique(rounded_values)
        )

        if unique_count <= MAX_DISCRETE_NUMERIC_CATEGORIES:
            discrete_columns.append(column)

    return discrete_columns


def smoothed_categorical_psi(
    reference_data: pd.Series,
    current_data: pd.Series,
    _column_type,
    threshold: float,
) -> tuple[float, bool]:
    """
    Calculate categorical PSI with additive smoothing.

    Supports numerical-looking categorical values such as:
    SibSp = 0, 1, 2, 3 ...
    Parch = 0, 1, 2, 3 ...

    Additive smoothing prevents infinite PSI when a category
    is present in one dataset but absent in the other.
    """

    reference_values = pd.to_numeric(
        pd.Series(reference_data),
        errors="coerce",
    ).dropna().to_numpy(dtype="float64")

    current_values = pd.to_numeric(
        pd.Series(current_data),
        errors="coerce",
    ).dropna().to_numpy(dtype="float64")

    if (
        len(reference_values) == 0
        or len(current_values) == 0
    ):
        return 0.0, False

    reference_rounded = np.rint(reference_values)
    current_rounded = np.rint(current_values)

    reference_is_integer = np.all(
        np.abs(reference_values - reference_rounded)
        <= INTEGER_TOLERANCE
    )

    current_is_integer = np.all(
        np.abs(current_values - current_rounded)
        <= INTEGER_TOLERANCE
    )

    if not reference_is_integer or not current_is_integer:
        raise ValueError(
            "Smoothed categorical PSI received non-integer values."
        )

    reference_values = reference_rounded.astype("int64")
    current_values = current_rounded.astype("int64")

    # Include categories present in either dataset.
    categories = np.union1d(
        reference_values,
        current_values,
    )

    category_count = len(categories)

    if category_count == 0:
        return 0.0, False

    reference_counts = np.array([
        np.sum(reference_values == category)
        for category in categories
    ], dtype="float64")

    current_counts = np.array([
        np.sum(current_values == category)
        for category in categories
    ], dtype="float64")

    alpha = PSI_SMOOTHING_ALPHA

    # Additive smoothing:
    # P(category) = (count + alpha) / (total + alpha * K)
    reference_distribution = (
        reference_counts + alpha
    ) / (
        len(reference_values) + alpha * category_count
    )

    current_distribution = (
        current_counts + alpha
    ) / (
        len(current_values) + alpha * category_count
    )

    psi_score = np.sum(
        (
            current_distribution
            - reference_distribution
        )
        * np.log(
            current_distribution
            / reference_distribution
        )
    )

    psi_score = float(psi_score)

    return psi_score, psi_score > float(threshold)

def apply_discrete_psi_results(
    report_data: dict,
    reference_dataframe: pd.DataFrame,
    current_dataframe: pd.DataFrame,
    discrete_columns: list[str],
) -> dict:
    """
    Replace Evidently's PSI results for discrete numerical features
    with our independently calculated, smoothed categorical PSI.

    Also recalculate the overall drifted-column count and share.
    """

    metrics = report_data.get("metrics", [])

    # Calculate our custom PSI for discrete features.
    custom_scores = {}

    for column in discrete_columns:

        score, _ = smoothed_categorical_psi(
            reference_data=reference_dataframe[column],
            current_data=current_dataframe[column],
            _column_type=None,
            threshold=PSI_THRESHOLD,
        )

        custom_scores[column] = float(score)

    # Replace the corresponding Evidently metric values.
    updated_columns = set()

    for metric in metrics:

        metric_name = str(
            metric.get("metric_name", "")
        )

        config = metric.get(
            "config",
            {},
        )

        column = config.get("column")

        if (
            "ValueDrift" not in metric_name
            or column not in custom_scores
        ):
            continue

        score = custom_scores[column]

        threshold = float(
            config.get("threshold")
            or PSI_THRESHOLD
        )

        metric["value"] = score

        config["method"] = "smoothed_categorical_psi"

        metric["metric_name"] = (
            f"ValueDrift(column={column},"
            f"method=smoothed_categorical_psi,"
            f"threshold={threshold})"
        )

        updated_columns.add(column)

    if updated_columns != set(discrete_columns):
        raise MonitoringUnavailableError(
            "Could not update all discrete-feature drift metrics. "
            f"Expected {discrete_columns}, updated {sorted(updated_columns)}."
        )

    # ---------------------------------------------
    # Recalculate overall drift summary
    # ---------------------------------------------

    total_columns = 0
    drifted_columns_count = 0

    for metric in metrics:

        metric_name = str(
            metric.get("metric_name", "")
        )

        if "ValueDrift" not in metric_name:
            continue

        config = metric.get(
            "config",
            {},
        )

        score = metric.get("value")

        if score is None:
            continue

        threshold = float(
            config.get("threshold")
            or PSI_THRESHOLD
        )

        total_columns += 1

        if float(score) > threshold:
            drifted_columns_count += 1

    if total_columns == 0:
        raise MonitoringUnavailableError(
            "No per-column drift metrics were found in the Evidently report."
        )

    drift_share = (
        drifted_columns_count / total_columns
    )

    # Update Evidently's overall DriftedColumnsCount metric.
    overall_metric_found = False

    for metric in metrics:

        metric_name = str(
            metric.get("metric_name", "")
        )

        if "DriftedColumnsCount" not in metric_name:
            continue

        metric["value"] = {
            "count": float(drifted_columns_count),
            "share": float(drift_share),
        }

        overall_metric_found = True
        break

    if not overall_metric_found:
        raise MonitoringUnavailableError(
            "Evidently did not return its overall drift summary metric."
        )

    return report_data


# ---------------------------------------------
# MLFLOW
# ---------------------------------------------

def get_mlflow_client() -> MlflowClient:

    mlflow.set_tracking_uri(
        settings.mlflow_tracking_uri
    )

    mlflow.set_registry_uri(
        settings.mlflow_tracking_uri
    )

    return MlflowClient()


# ---------------------------------------------
# SERIALIZATION
# ---------------------------------------------

def serialize_monitoring_report(
    report: MonitoringReport,
    include_report_data: bool = False,
) -> dict:

    result = {
        "id": report.id,
        "model_name": report.model_name,
        "model_version": report.model_version,
        "lookback_days": report.lookback_days,
        "reference_rows": report.reference_rows,
        "current_rows": report.current_rows,
        "total_columns": report.total_columns,
        "drifted_columns_count": report.drifted_columns_count,
        "drift_share": report.drift_share,
        "drift_detected": report.drift_detected,
        "prediction_drift_detected": report.prediction_drift_detected,
        "drifted_columns": report.drifted_columns,
        "column_results": report.column_results,
        "window_start": report.window_start.isoformat(),
        "window_end": report.window_end.isoformat(),
        "generated_at": report.generated_at.isoformat(),
    }

    if include_report_data:
        result["report_data"] = report.report_data

    return result


# ---------------------------------------------
# CREATE REFERENCE BASELINE FOR AN EXISTING MODEL
# ---------------------------------------------

def create_reference_baseline_for_version(
    db: Session,
    model_name: str,
    version: int,
) -> dict:

    client = get_mlflow_client()

    try:

        model_version = client.get_model_version(
            name=model_name,
            version=str(version),
        )

    except MlflowException as exc:

        raise MonitoringNotFoundError(
            f"Registered model '{model_name}' version {version} was not found."
        ) from exc

    if model_version.status != "READY":
        raise MonitoringConflictError(
            "Only READY model versions can receive reference baselines."
        )

    tags = dict(
        model_version.tags or {}
    )
    if tags.get("modelops.lifecycle_status") == "archived":
        raise MonitoringConflictError(
            "Archived model versions cannot be monitored. "
            "Restore the model version first."
        )

    existing_uri = tags.get(
        "modelops.reference_artifact_uri"
    )

    # Creating a baseline is idempotent. Existing baselines are immutable.
    if existing_uri:

        return {
            "created": False,
            "model_name": model_name,
            "version": str(version),
            "reference_artifact_uri": existing_uri,
            "reference_rows": int(
                tags.get("modelops.reference_rows", "0")
            ),
            "message": "A reference baseline already exists.",
        }

    training_run_id = tags.get(
        "modelops.training_run_id"
    )

    preprocessing_run_id = tags.get(
        "modelops.preprocessing_run_id"
    )

    if not training_run_id or not preprocessing_run_id:
        raise MonitoringConflictError(
            "The registered model does not contain training lineage metadata."
        )

    training_run = db.get(
        TrainingRun,
        training_run_id,
    )

    preprocessing_run = db.get(
        PreprocessingRun,
        preprocessing_run_id,
    )

    if training_run is None or preprocessing_run is None:
        raise MonitoringConflictError(
            "The original training or preprocessing metadata is missing."
        )

    if (
        training_run.preprocessing_run_id
        != preprocessing_run.id
    ):
        raise MonitoringConflictError(
            "The registered model's training lineage is inconsistent."
        )

    reference_dataset = db.get(
        Dataset,
        preprocessing_run.test_dataset_id,
    )

    if reference_dataset is None:
        raise MonitoringConflictError(
            "The held-out reference dataset is missing."
        )

    try:

        estimator = load_sklearn_model(
            f"models:/{model_name}/{version}"
        )

        reference_dataframe = build_reference_dataframe(
            preprocessing_run=preprocessing_run,
            reference_dataset=reference_dataset,
            estimator=estimator,
        )

        experiment = mlflow.set_experiment(
            "ModelOps Monitoring Baselines"
        )

        with mlflow.start_run(
            experiment_id=experiment.experiment_id,
            run_name=f"reference-{model_name}-v{version}",
        ):

            mlflow.set_tags({
                "modelops.artifact_type": "monitoring_reference",
                "modelops.model_name": model_name,
                "modelops.model_version": str(version),
                "modelops.reference_dataset_id": reference_dataset.id,
            })

            metadata = log_reference_dataframe_artifact(
                reference_dataframe
            )

        reference_tags = {
            "modelops.reference_artifact_uri": metadata["artifact_uri"],
            "modelops.reference_artifact_sha256": metadata["sha256"],
            "modelops.reference_rows": str(metadata["rows"]),
            "modelops.reference_dataset_id": reference_dataset.id,
            "modelops.reference_dataset_role": "held_out_test_partition",
            "modelops.reference_prediction_column": PREDICTION_COLUMN,
        }

        for key, value in reference_tags.items():

            client.set_model_version_tag(
                name=model_name,
                version=str(version),
                key=key,
                value=value,
            )

        logger.info(
            "Created monitoring baseline for %s version %s",
            model_name,
            version,
        )

        return {
            "created": True,
            "model_name": model_name,
            "version": str(version),
            "reference_artifact_uri": metadata["artifact_uri"],
            "reference_artifact_sha256": metadata["sha256"],
            "reference_rows": metadata["rows"],
            "reference_columns": len(metadata["columns"]),
            "reference_dataset_id": reference_dataset.id,
            "reference_dataset_role": "held_out_test_partition",
        }

    except (
        MonitoringError,
        ReferenceDataError,
        ValueError,
        FileNotFoundError,
    ):
        raise

    except Exception as exc:

        logger.exception(
            "Reference baseline creation failed for %s version %s",
            model_name,
            version,
        )

        raise MonitoringUnavailableError(
            "Could not create the MLflow reference artifact. "
            "Check MLflow, object storage, and the local reference dataset."
        ) from exc


# ---------------------------------------------
# LOAD AND VALIDATE REFERENCE DATA
# ---------------------------------------------

def load_reference_dataframe(
    model_version,
) -> pd.DataFrame:

    tags = dict(
        model_version.tags or {}
    )

    artifact_uri = tags.get(
        "modelops.reference_artifact_uri"
    )

    expected_sha256 = tags.get(
        "modelops.reference_artifact_sha256"
    )

    if (
        not artifact_uri
        or not REFERENCE_URI_PATTERN.fullmatch(artifact_uri)
    ):
        raise MonitoringConflictError(
            "This model version has no valid reference baseline. "
            "Create one using the baseline endpoint first."
        )

    if (
        not expected_sha256
        or not SHA256_PATTERN.fullmatch(expected_sha256)
    ):
        raise MonitoringConflictError(
            "The reference artifact checksum metadata is invalid."
        )

    try:

        local_path = download_artifacts(
            artifact_uri=artifact_uri
        )

        if sha256_file(
            Path(local_path)
        ) != expected_sha256:
            raise MonitoringConflictError(
                "The reference artifact checksum validation failed."
            )

        reference_dataframe = pd.read_csv(
            local_path,
            encoding="utf-8-sig",
            low_memory=False,
        )

    except MonitoringError:
        raise

    except Exception as exc:

        logger.exception(
            "Could not download reference artifact."
        )

        raise MonitoringUnavailableError(
            "Could not download the reference artifact from MLflow."
        ) from exc

    if (
        reference_dataframe.empty
        or PREDICTION_COLUMN not in reference_dataframe.columns
    ):
        raise MonitoringConflictError(
            "The reference artifact does not contain a valid prediction baseline."
        )

    return reference_dataframe


# ---------------------------------------------
# EXTRACT EVIDENTLY METRICS
# ---------------------------------------------

def extract_drift_summary(
    report_data: dict,
    discrete_numeric_columns: list[str] | None = None,
) -> dict:

    discrete_columns = set(
        discrete_numeric_columns or []
    )

    column_results = {}

    drifted_count = None
    drift_share = None

    metrics = report_data.get(
        "metrics",
        [],
    )

    for metric in metrics:

        metric_name = str(
            metric.get("metric_name", "")
        )

        config = metric.get(
            "config",
            {},
        )

        value = metric.get(
            "value"
        )

        # Overall drift summary.
        if "DriftedColumnsCount" in metric_name:

            if isinstance(value, dict):

                drifted_count = int(
                    value.get("count", 0)
                )

                drift_share = float(
                    value.get("share", 0.0)
                )

            continue

        # Per-column PSI score.
        if "ValueDrift" in metric_name:

            column = config.get(
                "column"
            )

            if not column or value is None:
                continue

            score = float(value)

            threshold = float(
                config.get("threshold")
                or PSI_THRESHOLD
            )

            if column in discrete_columns:
                method = "smoothed_categorical_psi"
            else:
                method = str(
                    config.get("method")
                    or "psi"
                )

            # This service explicitly configures PSI, a distance
            # measure: larger PSI values indicate more distribution shift.
            drifted = score > threshold

            column_results[column] = {
                "drift_score": score,
                "threshold": threshold,
                "method": method,
                "drift_detected": drifted,
            }

    if not column_results:
        raise MonitoringUnavailableError(
            "Evidently did not return per-column drift metrics."
        )

    total_columns = len(column_results)

    calculated_drifted_count = sum(
        1
        for result in column_results.values()
        if result["drift_detected"]
    )

    if drifted_count is None:
        drifted_count = calculated_drifted_count

    if drift_share is None:
        drift_share = (
            drifted_count / total_columns
            if total_columns
            else 0.0
        )

    drift_detected = (
        drift_share >= DRIFT_SHARE_THRESHOLD
    )

    drifted_columns = [
        column
        for column, result in column_results.items()
        if result["drift_detected"]
    ]

    prediction_result = column_results.get(
        PREDICTION_COLUMN,
        {},
    )

    return {
        "drift_detected": drift_detected,
        "drifted_columns_count": drifted_count,
        "total_columns": total_columns,
        "drift_share": float(drift_share),
        "drifted_columns": drifted_columns,
        "column_results": column_results,
        "prediction_drift_detected": bool(
            prediction_result.get("drift_detected", False)
        ),
    }


# ---------------------------------------------
# BUILD CURRENT INFERENCE DATA
# ---------------------------------------------

def build_current_dataframe(
    db: Session,
    model_name: str,
    model_version: str,
    task_type: str,
    reference_dataframe: pd.DataFrame,
    window_start: datetime,
) -> pd.DataFrame:

    feature_columns = [
        column
        for column in reference_dataframe.columns
        if column != PREDICTION_COLUMN
    ]

    statement = (
        select(InferenceBatch)
        .where(
            InferenceBatch.model_name == model_name,
            InferenceBatch.model_version == model_version,
            InferenceBatch.created_at >= window_start,
        )
        .order_by(
            desc(InferenceBatch.created_at)
        )
        .limit(MAX_MONITORING_BATCHES)
    )

    batches = db.scalars(
        statement
    ).all()

    feature_rows = []
    prediction_values = []

    for batch in batches:

        if batch.feature_columns != feature_columns:
            raise MonitoringConflictError(
                "Inference telemetry feature schema does not match "
                "the registered model's reference schema."
            )

        if len(batch.feature_rows) != len(batch.prediction_results):
            raise MonitoringConflictError(
                "Inference telemetry contains mismatched feature "
                "and prediction counts."
            )

        for feature_row, prediction_result in zip(
            batch.feature_rows,
            batch.prediction_results,
        ):

            if len(feature_row) != len(feature_columns):
                raise MonitoringConflictError(
                    "Inference telemetry contains an invalid feature vector."
                )

            if "prediction" not in prediction_result:
                raise MonitoringConflictError(
                    "Inference telemetry contains a missing prediction."
                )

            feature_rows.append(
                [float(value) for value in feature_row]
            )

            prediction = prediction_result["prediction"]

            if task_type == "classification":
                prediction_values.append(
                    str(prediction)
                )

            else:
                prediction_values.append(
                    float(prediction)
                )

            if len(feature_rows) >= MAX_CURRENT_ROWS:
                break

        if len(feature_rows) >= MAX_CURRENT_ROWS:
            break

    if len(feature_rows) < MIN_DRIFT_ROWS:
        raise MonitoringConflictError(
            "Not enough recent inference records for a reliable drift check. "
            f"Found {len(feature_rows)} records; at least "
            f"{MIN_DRIFT_ROWS} are required. Generate more predictions "
            "and run the analysis again."
        )

    current_dataframe = pd.DataFrame(
        feature_rows,
        columns=feature_columns,
        dtype="float64",
    )

    current_dataframe[PREDICTION_COLUMN] = (
        prediction_values
    )

    return current_dataframe


# ---------------------------------------------
# RUN DRIFT ANALYSIS
# ---------------------------------------------

def create_drift_analysis(
    db: Session,
    model_name: str,
    version: int,
    lookback_days: int = 7,
) -> dict:

    client = get_mlflow_client()

    try:

        model_version = client.get_model_version(
            name=model_name,
            version=str(version),
        )

    except MlflowException as exc:

        raise MonitoringNotFoundError(
            f"Registered model '{model_name}' version {version} was not found."
        ) from exc

    if model_version.status != "READY":
        raise MonitoringConflictError(
            "Only READY model versions can be monitored."
        )

    tags = dict(
        model_version.tags or {}
    )
    if tags.get("modelops.lifecycle_status") == "archived":
        raise MonitoringConflictError(
            "Archived model versions cannot be monitored. "
            "Restore the model version first."
        )

    task_type = tags.get(
        "modelops.task_type"
    )

    if task_type not in {
        "classification",
        "regression",
    }:
        raise MonitoringConflictError(
            "The registered model has invalid task metadata."
        )

    reference_dataframe = load_reference_dataframe(
        model_version
    )

    # Restore categorical semantics after CSV inference. Numeric-looking
    # class labels such as "0" and "1" must remain categorical.
    if task_type == "classification":

        reference_dataframe[PREDICTION_COLUMN] = (
            reference_dataframe[PREDICTION_COLUMN].astype(str)
        )

    reference_rows = len(reference_dataframe)

    if reference_rows < MIN_DRIFT_ROWS:
        raise MonitoringConflictError(
            "The reference baseline contains too few rows for drift analysis. "
            f"Found {reference_rows}; at least {MIN_DRIFT_ROWS} are required."
        )

    window_end = datetime.now(timezone.utc)

    window_start = (
        window_end
        - timedelta(days=lookback_days)
    )

    current_dataframe = build_current_dataframe(
        db=db,
        model_name=model_name,
        model_version=str(version),
        task_type=task_type,
        reference_dataframe=reference_dataframe,
        window_start=window_start,
    )

    # Both frames must use the same exact column order.
    current_dataframe = current_dataframe[
        reference_dataframe.columns.tolist()
    ]

    # ---------------------------------------------
    # 1. Load the exact saved preprocessing pipeline
    # ---------------------------------------------

    preprocessing_artifact = load_monitoring_preprocessor(
        model_version
    )

    numeric_columns = preprocessing_artifact.get(
        "numeric_columns",
        [],
    )

    # ---------------------------------------------
    # 2. Restore original numerical values
    # ---------------------------------------------

    drift_reference_dataframe = restore_numeric_features(
        dataframe=reference_dataframe,
        preprocessing_artifact=preprocessing_artifact,
    )

    drift_current_dataframe = restore_numeric_features(
        dataframe=current_dataframe,
        preprocessing_artifact=preprocessing_artifact,
    )

    # ---------------------------------------------
    # 3. Identify discrete numerical features
    # ---------------------------------------------

    discrete_numeric_columns = identify_discrete_numeric_columns(
        reference_dataframe=drift_reference_dataframe,
        current_dataframe=drift_current_dataframe,
        numeric_columns=numeric_columns,
    )

    logger.info(
        "Discrete numerical features for drift analysis: %s",
        discrete_numeric_columns,
    )

    # Convert identified count features to categorical labels.
    # The custom PSI callback will process their integer values.
    for column in discrete_numeric_columns:

        drift_reference_dataframe[column] = (
            np.rint(
                drift_reference_dataframe[column].astype("float64")
            )
            .astype("int64")
            .astype(str)
        )

        drift_current_dataframe[column] = (
            np.rint(
                drift_current_dataframe[column].astype("float64")
            )
            .astype("int64")
            .astype(str)
        )


    # ---------------------------------------------
    # 5. Run Evidently
    # ---------------------------------------------

    try:

        report = Report(
            metrics=[
                DataDriftPreset(
                    method="psi",
                    threshold=PSI_THRESHOLD,
                    drift_share=DRIFT_SHARE_THRESHOLD,
                    include_tests=False,
                )
            ]
        )

        snapshot = report.run(
            current_data=drift_current_dataframe,
            reference_data=drift_reference_dataframe,
        )

        # JSON conversion also normalizes NumPy scalar types.
        report_data = json.loads(
            snapshot.json()
        )

        # Make the custom method explicit in the saved report metadata.
        for metric in report_data.get("metrics", []):

            config = metric.get("config", {})

            column = config.get("column")

            if column in discrete_numeric_columns:

                config["method"] = (
                    "smoothed_categorical_psi"
                )

                metric["metric_name"] = (
                    f"ValueDrift(column={column},"
                    f"method=smoothed_categorical_psi,"
                    f"threshold={PSI_THRESHOLD})"
                )

        # Replace PSI results for discrete numerical features
        # using smoothed categorical PSI.
        report_data = apply_discrete_psi_results(
            report_data=report_data,
            reference_dataframe=drift_reference_dataframe,
            current_dataframe=drift_current_dataframe,
            discrete_columns=discrete_numeric_columns,
        )

        summary = extract_drift_summary(
            report_data,
            discrete_numeric_columns=discrete_numeric_columns,
        )

    except MonitoringError:
        raise

    except Exception as exc:

        logger.exception(
            "Evidently drift analysis failed for %s version %s",
            model_name,
            version,
        )

        raise MonitoringUnavailableError(
            "Evidently could not complete the drift analysis. "
            "Check the input data and backend logs."
        ) from exc

    monitoring_report = MonitoringReport(
        id=str(uuid4()),
        model_name=model_name,
        model_version=str(version),
        lookback_days=lookback_days,
        reference_rows=reference_rows,
        current_rows=len(current_dataframe),
        total_columns=summary["total_columns"],
        drifted_columns_count=summary["drifted_columns_count"],
        drift_share=summary["drift_share"],
        drift_detected=summary["drift_detected"],
        prediction_drift_detected=summary[
            "prediction_drift_detected"
        ],
        drifted_columns=summary["drifted_columns"],
        column_results=summary["column_results"],
        report_data=report_data,
        window_start=window_start,
        window_end=window_end,
    )

    try:

        db.add(monitoring_report)

        # Apply the existing monitoring retention policy to reports too.
        cutoff = (
            window_end
            - timedelta(days=settings.monitoring_retention_days)
        )

        db.execute(
            delete(MonitoringReport).where(
                MonitoringReport.generated_at < cutoff
            )
        )

        db.commit()
        db.refresh(monitoring_report)

    except Exception as exc:

        db.rollback()

        logger.exception(
            "Could not persist monitoring report."
        )

        raise MonitoringUnavailableError(
            "Drift analysis completed, but its report could not be stored."
        ) from exc

    return serialize_monitoring_report(
        monitoring_report,
        include_report_data=True,
    )


# ---------------------------------------------
# MONITORING REPORT HISTORY
# ---------------------------------------------

def list_monitoring_reports(
    db: Session,
    model_name: str,
    version: int,
    limit: int = 20,
) -> dict:

    filters = (
        MonitoringReport.model_name == model_name,
        MonitoringReport.model_version == str(version),
    )

    total = db.scalar(
        select(func.count())
        .select_from(MonitoringReport)
        .where(*filters)
    ) or 0

    reports = db.scalars(
        select(MonitoringReport)
        .where(*filters)
        .order_by(
            desc(MonitoringReport.generated_at)
        )
        .limit(limit)
    ).all()

    return {
        "items": [
            serialize_monitoring_report(item)
            for item in reports
        ],
        "total": total,
    }


def get_monitoring_report(
    db: Session,
    report_id: str,
) -> dict:

    report = db.get(
        MonitoringReport,
        report_id,
    )

    if report is None:
        raise MonitoringNotFoundError(
            "Monitoring report not found."
        )

    return serialize_monitoring_report(
        report,
        include_report_data=True,
    )

# =====================================================
# MONITORING REPORT LIFECYCLE
# =====================================================

def delete_monitoring_report(
    db: Session,
    report_id: str,
) -> dict:

    report = db.get(
        MonitoringReport,
        report_id,
    )

    if report is None:
        raise MonitoringNotFoundError(
            "Monitoring report not found."
        )

    try:

        db.delete(report)
        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "success": True,
        "report_id": report_id,
        "message": "Monitoring report deleted.",
    }


def delete_monitoring_reports_for_version(
    db: Session,
    model_name: str,
    version: int,
) -> dict:
    """
    Remove the complete monitoring history for one model version.
    """

    try:

        result = db.execute(
            delete(MonitoringReport).where(
                MonitoringReport.model_name == model_name,
                MonitoringReport.model_version == str(version),
            )
        )

        deleted_count = int(
            cast(Any, result).rowcount or 0
        )

        db.commit()

    except Exception:
        db.rollback()
        raise

    return {
        "success": True,
        "model_name": model_name,
        "version": str(version),
        "deleted_reports": deleted_count,
        "message": "Monitoring history cleared.",
    }