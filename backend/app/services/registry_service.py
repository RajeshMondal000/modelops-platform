import logging
import re

import mlflow

from mlflow import MlflowClient
from mlflow.exceptions import MlflowException

from app.core.config import settings

from app.models.preprocessing_run import PreprocessingRun
from app.models.training_run import TrainingRun

from app.services.preprocessing_artifacts import sha256_file
from app.services.storage import resolve_storage_key
import mlflow.sklearn as mlflow_sklearn

from app.models.dataset import Dataset
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.inference_batch import InferenceBatch
from app.models.monitoring_report import MonitoringReport

from app.services.reference_service import (
    PREDICTION_COLUMN,
    build_reference_dataframe,
    log_reference_dataframe_artifact,
)

logger = logging.getLogger("modelops.registry")


MODEL_NAME_PATTERN = re.compile(
    r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
)

ALIAS_PATTERN = re.compile(
    r"^(?!v[0-9]+$)[A-Za-z][A-Za-z0-9_-]{0,63}$"
)


class RegistryError(RuntimeError):
    pass


class RegistryNotFoundError(RegistryError):
    pass


class RegistryConflictError(RegistryError):
    pass


class RegistryServiceUnavailable(RegistryError):
    pass


def get_mlflow_client() -> MlflowClient:

    mlflow.set_tracking_uri(
        settings.mlflow_tracking_uri
    )

    # The tracking and registry stores use the same MLflow server.
    mlflow.set_registry_uri(
        settings.mlflow_tracking_uri
    )

    return MlflowClient()


def validate_model_name(name: str) -> None:

    if not MODEL_NAME_PATTERN.fullmatch(name):
        raise ValueError(
            "Invalid model name. Use letters, numbers, "
            "underscores, periods, and hyphens."
        )


def serialize_model_version(version) -> dict:

    return {
        "name": version.name,
        "version": str(version.version),
        "status": version.status,
        "source": version.source,
        "run_id": version.run_id,
        "description": version.description,
        "tags": dict(version.tags or {}),
        "aliases": list(version.aliases or []),
        "creation_timestamp": version.creation_timestamp,
        "last_updated_timestamp": version.last_updated_timestamp,
    }


def register_training_run(
    training_run: TrainingRun,
    preprocessing_run: PreprocessingRun,
    reference_dataset: Dataset,
    model_name: str,
    description: str | None = None,
) -> dict:

    validate_model_name(model_name)

    # ---------------------------------------------
    # 1. Validate the training run
    # ---------------------------------------------

    if training_run.status != "completed":
        raise RegistryConflictError(
            "Only successfully completed training runs can be registered."
        )

    if not training_run.model_uri:
        raise RegistryConflictError(
            "The training run does not contain an MLflow model URI."
        )

    if preprocessing_run.id != training_run.preprocessing_run_id:
        raise RegistryConflictError(
            "The preprocessing run does not match the training run."
        )

    # ---------------------------------------------
    # 2. Validate the fitted preprocessing artifact
    # ---------------------------------------------

    artifact_metadata = (
        preprocessing_run.config or {}
    ).get("preprocessor_artifact")

    if not artifact_metadata:
        raise RegistryConflictError(
            "The preprocessing run does not contain a saved fitted pipeline."
        )

    storage_key = artifact_metadata.get("storage_key")
    expected_storage_key = f"{preprocessing_run.id}.joblib"

    if storage_key != expected_storage_key:
        raise RegistryConflictError(
            "The preprocessing artifact reference is invalid."
        )

    artifact_path = resolve_storage_key(storage_key)

    if not artifact_path.is_file():
        raise RegistryConflictError(
            "The fitted preprocessing artifact is missing from local storage."
        )

    expected_sha256 = artifact_metadata.get("sha256")
    actual_sha256 = sha256_file(artifact_path)

    if not expected_sha256 or actual_sha256 != expected_sha256:
        raise RegistryConflictError(
            "The preprocessing artifact checksum validation failed."
        )

    # ---------------------------------------------
    # 3. Connect to MLflow
    # ---------------------------------------------

    client = get_mlflow_client()

    try:

        # Avoid accidentally registering the same training run
        # multiple times under the same registered model.
        registered_models = client.search_registered_models(
            max_results=1000,
        )

        existing_model = next(
            (
                model
                for model in registered_models
                if model.name == model_name
            ),
            None,
        )

        if existing_model is not None:

            existing_versions = client.search_model_versions(
                filter_string=f"name='{model_name}'",
            )

            for version in existing_versions:

                existing_training_id = (
                    version.tags or {}
                ).get("modelops.training_run_id")

                if existing_training_id == training_run.id:
                    raise RegistryConflictError(
                        "This training run is already registered "
                        f"under model '{model_name}' "
                        f"as version {version.version}."
                    )

        # -----------------------------------------
        # 4. Persist the preprocessing artifact in MLflow
        # -----------------------------------------

        experiment = mlflow.set_experiment(
            "ModelOps Registry Artifacts"
        )

        with mlflow.start_run(
            experiment_id=experiment.experiment_id,
            run_name=f"model-artifacts-{training_run.id[:8]}",
        ) as artifact_run:

            artifact_run_id = artifact_run.info.run_id

            mlflow.set_tags({
                "modelops.artifact_type": "model_version_artifacts",
                "modelops.training_run_id": training_run.id,
                "modelops.preprocessing_run_id": preprocessing_run.id,
            })

            # Store the exact fitted preprocessing pipeline.
            mlflow.log_artifact(
                str(artifact_path),
                artifact_path="preprocessing",
            )

            # Load the already-trained estimator.
            estimator = mlflow_sklearn.load_model(
                training_run.model_uri
            )

            # Build the reference distribution from the held-out test set.
            reference_dataframe = build_reference_dataframe(
                preprocessing_run=preprocessing_run,
                reference_dataset=reference_dataset,
                estimator=estimator,
            )

            # Store the baseline in the same MLflow artifact run.
            reference_metadata = log_reference_dataframe_artifact(
                reference_dataframe
            )

        preprocessor_uri = (
            f"runs:/{artifact_run_id}/"
            f"preprocessing/{storage_key}"
        )

        # -----------------------------------------
        # 5. Prepare version metadata
        # -----------------------------------------

        results = training_run.results or {}

        tags = {
            "modelops.training_run_id": training_run.id,
            "modelops.preprocessing_run_id": preprocessing_run.id,
            "modelops.task_type": preprocessing_run.task_type,
            "modelops.target_column": preprocessing_run.target_column,
            "modelops.best_model": training_run.best_model_name or "",

            "modelops.preprocessor_artifact_uri": preprocessor_uri,
            "modelops.preprocessor_artifact_sha256": actual_sha256,

            "modelops.reference_artifact_uri": (
                reference_metadata["artifact_uri"]
            ),

            "modelops.reference_artifact_sha256": (
                reference_metadata["sha256"]
            ),

            "modelops.reference_rows": str(
                reference_metadata["rows"]
            ),

            "modelops.reference_dataset_id": reference_dataset.id,

            "modelops.reference_dataset_role": "held_out_test_partition",

            "modelops.reference_prediction_column": PREDICTION_COLUMN,

            "modelops.feature_count": str(
                len(preprocessing_run.feature_columns)
            ),
        }

        if results.get("test_metrics"):
            import json

            tags["modelops.test_metrics"] = json.dumps(
                results["test_metrics"],
                sort_keys=True,
            )

        if results.get("best_cv_metrics"):
            import json

            tags["modelops.cv_metrics"] = json.dumps(
                results["best_cv_metrics"],
                sort_keys=True,
            )

        # -----------------------------------------
        # 6. Register the trained MLflow model
        # -----------------------------------------

        registered_version = mlflow.register_model(
            model_uri=training_run.model_uri,
            name=model_name,
            tags=tags,
            await_registration_for=120,
        )

        if registered_version.status != "READY":
            raise RegistryServiceUnavailable(
                "MLflow received the registration request, "
                "but the model version is not ready yet. "
                f"Current status: {registered_version.status}."
            )

        if description:
            client.update_registered_model(
                name=model_name,
                description=description,
            )

        logger.info(
            "Registered model %s version %s from training run %s",
            model_name,
            registered_version.version,
            training_run.id,
        )

        return serialize_model_version(
            registered_version
        )

    except (
        RegistryError,
        ValueError,
    ):
        raise

    except MlflowException as exc:

        logger.exception(
            "MLflow registration failed for training run %s",
            training_run.id,
        )

        raise RegistryServiceUnavailable(
            "MLflow Model Registry operation failed. "
            "Check that the MLflow server is healthy."
        ) from exc


def list_registered_models() -> list[dict]:

    client = get_mlflow_client()

    try:

        models = client.search_registered_models(
            max_results=1000,
        )

        response = []

        for model in models:

            versions = client.search_model_versions(
                filter_string=f"name='{model.name}'",
            )

            ordered_versions = sorted(
                versions,
                key=lambda item: int(item.version),
                reverse=True,
            )

            response.append({
                "name": model.name,
                "description": model.description,
                "tags": dict(model.tags or {}),
                "aliases": dict(model.aliases or {}),
                "versions": [
                    serialize_model_version(version)
                    for version in ordered_versions
                ],
            })

        return sorted(
            response,
            key=lambda item: item["name"].lower(),
        )

    except MlflowException as exc:

        logger.exception(
            "Could not retrieve registered models."
        )

        raise RegistryServiceUnavailable(
            "Could not retrieve models from MLflow."
        ) from exc


def list_model_versions(
    model_name: str,
) -> list[dict]:

    validate_model_name(model_name)

    client = get_mlflow_client()

    try:

        client.get_registered_model(model_name)

        versions = client.search_model_versions(
            filter_string=f"name='{model_name}'",
        )

        ordered_versions = sorted(
            versions,
            key=lambda item: int(item.version),
            reverse=True,
        )

        return [
            serialize_model_version(version)
            for version in ordered_versions
        ]

    except MlflowException as exc:

        raise RegistryNotFoundError(
            f"Registered model '{model_name}' was not found."
        ) from exc


def set_model_alias(
    model_name: str,
    version: int,
    alias: str,
) -> dict:

    validate_model_name(model_name)

    if not ALIAS_PATTERN.fullmatch(alias):
        raise ValueError(
            "Invalid alias. Alias names cannot use reserved "
            "version-style names such as v1 or v2."
        )

    client = get_mlflow_client()

    try:

        model_version = client.get_model_version(
            name=model_name,
            version=str(version),
        )

        if model_version.status != "READY":
            raise RegistryConflictError(
                "Only READY model versions can receive aliases."
            )

        tags = dict(model_version.tags or {})

        if tags.get("modelops.lifecycle_status") == "archived":
            raise RegistryConflictError(
                 "Aliases cannot be assigned to an archived model version. "
                "Restore the version first."
            )

        client.set_registered_model_alias(
            name=model_name,
            alias=alias,
            version=str(version),
        )

        updated_version = client.get_model_version(
            name=model_name,
            version=str(version),
        )

        return serialize_model_version(
            updated_version
        )

    except RegistryError:
        raise

    except MlflowException as exc:

        raise RegistryNotFoundError(
            f"Model '{model_name}' or version {version} was not found."
        ) from exc


def delete_model_alias(
    model_name: str,
    alias: str,
) -> dict:

    validate_model_name(model_name)

    if not ALIAS_PATTERN.fullmatch(alias):
        raise ValueError("Invalid alias name.")

    client = get_mlflow_client()

    try:

        client.delete_registered_model_alias(
            name=model_name,
            alias=alias,
        )

        return {
            "success": True,
            "model_name": model_name,
            "alias": alias,
        }

    except MlflowException as exc:

        raise RegistryNotFoundError(
            f"Alias '{alias}' was not found for model '{model_name}'."
        ) from exc


# =====================================================
# REGISTERED MODEL VERSION LIFECYCLE
# =====================================================

LIFECYCLE_STATUS_TAG = "modelops.lifecycle_status"
ARCHIVED_AT_TAG = "modelops.archived_at"
RESTORED_AT_TAG = "modelops.restored_at"


def get_model_version_for_lifecycle(
    client,
    model_name: str,
    version: int,
):
    validate_model_name(model_name)

    if version < 1:
        raise ValueError("Model version must be a positive integer.")

    try:
        registered_model = client.get_registered_model(
            model_name
        )

        model_version = client.get_model_version(
            name=model_name,
            version=str(version),
        )

        return registered_model, model_version

    except MlflowException as exc:
        raise RegistryNotFoundError(
            f"Model '{model_name}' or version {version} was not found."
        ) from exc


def get_aliases_for_version(
    registered_model,
    version: int,
) -> list[str]:

    aliases = dict(
        registered_model.aliases or {}
    )

    return sorted(
        alias
        for alias, target_version in aliases.items()
        if str(target_version) == str(version)
    )


def archive_registered_model_version(
    model_name: str,
    version: int,
) -> dict:
    """
    Soft-archive a registered model version using ModelOps tags.

    This does not delete the MLflow model version.
    """

    client = get_mlflow_client()

    registered_model, model_version = (
        get_model_version_for_lifecycle(
            client,
            model_name,
            version,
        )
    )

    tags = dict(model_version.tags or {})

    if tags.get(LIFECYCLE_STATUS_TAG) == "archived":
        return serialize_model_version(model_version)

    if model_version.status != "READY":
        raise RegistryConflictError(
            "Only READY model versions can be archived."
        )

    aliases = get_aliases_for_version(
        registered_model,
        version,
    )

    if aliases:
        raise RegistryConflictError(
            "Remove these aliases before archiving this version: "
            + ", ".join(aliases)
        )

    archived_at = datetime.now(
        timezone.utc
    ).isoformat()

    try:

        client.set_model_version_tag(
            name=model_name,
            version=str(version),
            key=LIFECYCLE_STATUS_TAG,
            value="archived",
        )

        client.set_model_version_tag(
            name=model_name,
            version=str(version),
            key=ARCHIVED_AT_TAG,
            value=archived_at,
        )

        updated = client.get_model_version(
            name=model_name,
            version=str(version),
        )

        return serialize_model_version(updated)

    except MlflowException as exc:

        raise RegistryServiceUnavailable(
            "Could not archive the registered model version."
        ) from exc


def restore_registered_model_version(
    model_name: str,
    version: int,
) -> dict:
    """
    Restore a previously archived model version.
    """

    client = get_mlflow_client()

    _, model_version = get_model_version_for_lifecycle(
        client,
        model_name,
        version,
    )

    tags = dict(
        model_version.tags or {}
    )

    if tags.get(LIFECYCLE_STATUS_TAG) != "archived":
        raise RegistryConflictError(
            "This model version is not archived."
        )

    try:

        client.set_model_version_tag(
            name=model_name,
            version=str(version),
            key=LIFECYCLE_STATUS_TAG,
            value="active",
        )

        client.set_model_version_tag(
            name=model_name,
            version=str(version),
            key=RESTORED_AT_TAG,
            value=datetime.now(timezone.utc).isoformat(),
        )

        updated = client.get_model_version(
            name=model_name,
            version=str(version),
        )

        return serialize_model_version(updated)

    except MlflowException as exc:

        raise RegistryServiceUnavailable(
            "Could not restore the registered model version."
        ) from exc


def delete_registered_model_version(
    db: Session,
    model_name: str,
    version: int,
) -> dict:
    """
    Permanently delete an archived model version.

    Deletion is blocked while:
      - an alias points to this version
      - monitoring reports still reference this version
      - inference telemetry still references this version
    """

    client = get_mlflow_client()

    registered_model, model_version = (
        get_model_version_for_lifecycle(
            client,
            model_name,
            version,
        )
    )

    tags = dict(
        model_version.tags or {}
    )

    if tags.get(LIFECYCLE_STATUS_TAG) != "archived":
        raise RegistryConflictError(
            "Archive this model version before permanently deleting it."
        )

    aliases = get_aliases_for_version(
        registered_model,
        version,
    )

    if aliases:
        raise RegistryConflictError(
            "Cannot delete this version while aliases point to it: "
            + ", ".join(aliases)
        )

    report_count = db.scalar(
        select(func.count())
        .select_from(MonitoringReport)
        .where(
            MonitoringReport.model_name == model_name,
            MonitoringReport.model_version == str(version),
        )
    ) or 0

    telemetry_count = db.scalar(
        select(func.count())
        .select_from(InferenceBatch)
        .where(
            InferenceBatch.model_name == model_name,
            InferenceBatch.model_version == str(version),
        )
    ) or 0

    dependencies = []

    if report_count:
        dependencies.append(
            f"{report_count} monitoring report(s)"
        )

    if telemetry_count:
        dependencies.append(
            f"{telemetry_count} inference batch(es)"
        )

    if dependencies:
        raise RegistryConflictError(
            "Cannot permanently delete this model version because "
            + " and ".join(dependencies)
            + " still reference it. Remove the associated monitoring "
            "history and inference telemetry first."
        )

    try:

        client.delete_model_version(
            name=model_name,
            version=str(version),
        )

    except MlflowException as exc:

        raise RegistryServiceUnavailable(
            "MLflow could not permanently delete the model version."
        ) from exc

    logger.warning(
        "Permanently deleted registered model %s version %s",
        model_name,
        version,
    )

    return {
        "success": True,
        "model_name": model_name,
        "version": str(version),
        "message": "Registered model version permanently deleted.",
    }


def delete_empty_registered_model(
    model_name: str,
) -> dict:
    """
    Delete the registered-model container only after all its versions
    have been permanently removed.
    """

    validate_model_name(model_name)

    client = get_mlflow_client()

    try:

        client.get_registered_model(model_name)

        versions = client.search_model_versions(
            filter_string=f"name='{model_name}'",
            max_results=1000,
        )

        if versions:
            version_numbers = ", ".join(
                str(item.version)
                for item in versions
            )

            raise RegistryConflictError(
                "This registered model still contains version(s): "
                f"{version_numbers}. Delete each version individually first."
            )

        client.delete_registered_model(
            name=model_name,
        )

        return {
            "success": True,
            "model_name": model_name,
            "message": "Empty registered model deleted.",
        }

    except RegistryError:
        raise

    except MlflowException as exc:

        raise RegistryNotFoundError(
            f"Registered model '{model_name}' was not found."
        ) from exc