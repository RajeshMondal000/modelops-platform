import json
import logging
import re

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import mlflow
import pandas as pd

from mlflow import MlflowClient
from mlflow.artifacts import download_artifacts
from mlflow.exceptions import MlflowException
from mlflow.sklearn import load_model as load_sklearn_model

from sqlalchemy import delete, desc, func, select
from sqlalchemy.orm import Session

from evidently import Report
from evidently.presets import DataDriftPreset
from pathlib import Path
from app.core.config import settings

from app.models.dataset import Dataset
from app.models.inference_batch import InferenceBatch
from app.models.monitoring_report import MonitoringReport
from app.models.preprocessing_run import PreprocessingRun
from app.models.training_run import TrainingRun

from app.services.preprocessing_artifacts import sha256_file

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

PSI_THRESHOLD = 0.1

DRIFT_SHARE_THRESHOLD = 0.5

MIN_DRIFT_ROWS = 30

MAX_CURRENT_ROWS = 5000

MAX_MONITORING_BATCHES = 100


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
) -> dict:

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
            current_data=current_dataframe,
            reference_data=reference_dataframe,
        )

        # JSON conversion also normalizes NumPy scalar types.
        report_data = json.loads(
            snapshot.json()
        )

        summary = extract_drift_summary(
            report_data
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