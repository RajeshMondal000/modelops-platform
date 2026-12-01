import logging

from datetime import datetime, timezone
from uuid import uuid4

from mlflow.exceptions import MlflowException

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.deployment import Deployment

from app.services.registry_service import (
    get_mlflow_client,
    validate_model_name,
)

from app.services.deployment_runtime import (
    deployment_runtime,
    DeploymentRuntimeCapacityError,
    DeploymentRuntimeBusyError,
)

from app.services.inference_service import (
    InferenceConflictError,
    InferenceNotFoundError,
    InferenceUnavailableError,
)


logger = logging.getLogger("modelops.deployments")


class DeploymentError(RuntimeError):
    pass


class DeploymentNotFoundError(DeploymentError):
    pass


class DeploymentConflictError(DeploymentError):
    pass


class DeploymentUnavailableError(DeploymentError):
    pass


# =====================================================
# MODEL VERSION VALIDATION
# =====================================================

def get_deployable_model_version(
    model_name: str,
    version: int,
):
    """
    Validate the requested registered model version.

    Only READY and non-archived versions can be configured
    for deployment.
    """

    validate_model_name(model_name)

    if version < 1:
        raise ValueError(
            "Model version must be a positive integer."
        )

    try:

        client = get_mlflow_client()

        model_version = client.get_model_version(
            name=model_name,
            version=str(version),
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

            raise DeploymentNotFoundError(
                f"Registered model '{model_name}' version "
                f"{version} was not found."
            ) from exc

        logger.exception(
            "Could not validate model %s version %s",
            model_name,
            version,
        )

        raise DeploymentUnavailableError(
            "Could not validate the registered model version. "
            "Check the MLflow server."
        ) from exc

    if model_version.status != "READY":

        raise DeploymentConflictError(
            "Only READY registered model versions can be deployed. "
            f"Current status: {model_version.status}."
        )

    tags = dict(
        model_version.tags or {}
    )

    if tags.get("modelops.lifecycle_status") == "archived":

        raise DeploymentConflictError(
            "Archived model versions cannot be deployed. "
            "Restore the version first."
        )

    return model_version


# =====================================================
# CREATE DEPLOYMENT
# =====================================================

def create_deployment(
    db: Session,
    name: str,
    model_name: str,
    model_version: int,
    environment: str,
    description: str | None = None,
    resource_profile: str = "standard",
) -> Deployment:
    """
    Create a deployment definition.

    Stage 2A stores deployment configuration only.
    It does not launch a model-serving process.
    """

    model_metadata = get_deployable_model_version(
        model_name=model_name,
        version=model_version,
    )

    normalized_name = name.strip()
    name_key = normalized_name.casefold()

    existing = db.scalar(
        select(Deployment).where(
            Deployment.name_key == name_key
        )
    )

    if existing is not None:

        raise DeploymentConflictError(
            f"A deployment named '{normalized_name}' already exists."
        )

    deployment = Deployment(
        id=str(uuid4()),

        name=normalized_name,
        name_key=name_key,

        model_name=model_name,
        model_version=str(model_version),
        resource_profile=resource_profile,

        model_uri=(
            f"models:/{model_name}/{model_version}"
        ),

        mlflow_run_id=model_metadata.run_id,

        environment=environment,
        status="configured",

        description=description.strip() if description else None,
    )

    try:

        db.add(deployment)
        db.commit()
        db.refresh(deployment)

        return deployment

    except IntegrityError as exc:

        db.rollback()

        raise DeploymentConflictError(
            "A deployment with this name already exists."
        ) from exc

    except Exception:

        db.rollback()
        raise


# =====================================================
# LIST DEPLOYMENTS
# =====================================================

def list_deployments(
    db: Session,
    offset: int = 0,
    limit: int = 50,
    model_name: str | None = None,
    environment: str | None = None,
    status: str | None = None,
) -> dict:

    filters = []

    if model_name:
        filters.append(
            Deployment.model_name == model_name
        )

    if environment:
        filters.append(
            Deployment.environment == environment
        )

    if status:
        filters.append(
            Deployment.status == status
        )

    total = db.scalar(
        select(func.count())
        .select_from(Deployment)
        .where(*filters)
    ) or 0

    items = db.scalars(
        select(Deployment)
        .where(*filters)
        .order_by(
            Deployment.created_at.desc()
        )
        .offset(offset)
        .limit(limit)
    ).all()

    return {
        "items": items,
        "total": total,
        "offset": offset,
        "limit": limit,
    }


# =====================================================
# GET DEPLOYMENT
# =====================================================

def get_deployment(
    db: Session,
    deployment_id: str,
) -> Deployment:

    deployment = db.get(
        Deployment,
        deployment_id,
    )

    if deployment is None:

        raise DeploymentNotFoundError(
            "Deployment not found."
        )

    return deployment


# =====================================================
# STOP DEPLOYMENT
# =====================================================

def stop_deployment(
    db: Session,
    deployment_id: str,
) -> Deployment:

    deployment = get_deployment(
        db,
        deployment_id,
    )

    if deployment.status == "stopped":
        try:
            deployment_runtime.deactivate(deployment.id)
        except InferenceConflictError as exc:
            deployment.status = "failed"
            deployment.last_error = str(exc)[:2000]
            deployment.updated_at = datetime.now(timezone.utc)
            db.commit()
            raise DeploymentConflictError(str(exc)) from exc
        except InferenceUnavailableError as exc:
            deployment.status = "failed"
            deployment.last_error = str(exc)[:2000]
            deployment.updated_at = datetime.now(timezone.utc)
            db.commit()
            raise DeploymentUnavailableError(str(exc)) from exc

        return deployment

    if deployment.status in {"starting", "stopping"}:
        raise DeploymentConflictError(
            f"Cannot stop a deployment in state '{deployment.status}'."
        )

    deployment.status = "stopping"
    deployment.updated_at = datetime.now(timezone.utc)

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    try:
        deployment_runtime.deactivate(deployment.id)
    except InferenceConflictError as exc:
        deployment.status = "failed"
        deployment.last_error = str(exc)[:2000]
        deployment.updated_at = datetime.now(timezone.utc)
        db.commit()
        raise DeploymentConflictError(str(exc)) from exc
    except InferenceUnavailableError as exc:
        deployment.status = "failed"
        deployment.last_error = str(exc)[:2000]
        deployment.updated_at = datetime.now(timezone.utc)
        db.commit()
        raise DeploymentUnavailableError(str(exc)) from exc

    deployment.status = "stopped"
    deployment.stopped_at = datetime.now(timezone.utc)
    deployment.updated_at = datetime.now(timezone.utc)

    try:
        db.commit()
        db.refresh(deployment)
        return deployment
    except Exception:
        db.rollback()
        raise


# =====================================================
# DELETE DEPLOYMENT
# =====================================================

def delete_deployment(
    db: Session,
    deployment_id: str,
) -> dict:
    """
    Delete a deployment definition only after it is stopped.
    """

    deployment = get_deployment(
        db,
        deployment_id,
    )

    if deployment.status != "stopped":

        raise DeploymentConflictError(
            "Stop the deployment before deleting it."
        )

    try:
        try:
            deployment_runtime.remove(deployment.id)
        except InferenceConflictError as exc:
            raise DeploymentConflictError(str(exc)) from exc
        except InferenceUnavailableError as exc:
            raise DeploymentUnavailableError(str(exc)) from exc

        db.delete(deployment)
        db.commit()

    except Exception:

        db.rollback()
        raise

    return {
        "success": True,
        "deployment_id": deployment_id,
        "message": "Deployment definition deleted.",
    }


def _mark_deployment_failed(
    db: Session,
    deployment: Deployment,
    message: str,
) -> None:

    try:
        deployment_runtime.deactivate(deployment.id)
    except Exception:
        # Persist the failed state even if the controller is temporarily down.
        logger.exception(
            "Could not stop serving container for failed deployment %s",
            deployment.id,
        )

    deployment.status = "failed"
    deployment.last_error = message[:2000]
    deployment.updated_at = datetime.now(timezone.utc)

    try:
        db.commit()
        db.refresh(deployment)
    except Exception:
        db.rollback()
        raise


def start_deployment(
    db: Session,
    deployment_id: str,
    force: bool = False,
) -> Deployment:

    deployment = get_deployment(
        db,
        deployment_id,
    )

    if deployment.status in {"starting", "stopping"}:
        raise DeploymentConflictError(
            f"Cannot start a deployment in state '{deployment.status}'."
        )

    if (
        deployment.status == "running"
        and deployment_runtime.is_active(deployment.id)
        and not force
    ):
        return deployment

    if force:
        deployment_runtime.deactivate(deployment.id)

    deployment.status = "starting"
    deployment.last_error = None
    deployment.updated_at = datetime.now(timezone.utc)

    try:
        db.commit()
        db.refresh(deployment)
    except Exception:
        db.rollback()
        raise

    try:

        deployment_runtime.activate(
            deployment_id=deployment.id,
            model_name=deployment.model_name,
            model_version=deployment.model_version,
            resource_profile=deployment.resource_profile,
        )

    except DeploymentRuntimeCapacityError as exc:

        _mark_deployment_failed(db, deployment, str(exc))

        raise DeploymentConflictError(str(exc)) from exc

    except DeploymentRuntimeBusyError as exc:
        # Another request is already activating this deployment.
        # Do not overwrite its "starting" state with "failed".
        raise DeploymentConflictError(str(exc)) from exc

    except InferenceNotFoundError as exc:

        _mark_deployment_failed(db, deployment, str(exc))

        raise DeploymentNotFoundError(str(exc)) from exc

    except InferenceConflictError as exc:

        _mark_deployment_failed(db, deployment, str(exc))

        raise DeploymentConflictError(str(exc)) from exc

    except InferenceUnavailableError as exc:

        _mark_deployment_failed(db, deployment, str(exc))

        raise DeploymentUnavailableError(str(exc)) from exc

    except Exception as exc:

        logger.exception(
            "Activation failed for deployment %s",
            deployment.id,
        )

        message = (
            "Model activation failed. Check the API, MLflow, "
            "and object-storage logs."
        )

        _mark_deployment_failed(db, deployment, message)

        raise DeploymentUnavailableError(message) from exc

    deployment.status = "running"
    deployment.started_at = datetime.now(timezone.utc)
    deployment.stopped_at = None
    deployment.last_error = None
    deployment.updated_at = datetime.now(timezone.utc)

    try:
        db.commit()
        db.refresh(deployment)
        return deployment

    except Exception:
        db.rollback()
        deployment_runtime.deactivate(deployment.id)
        raise


def restart_deployment(
    db: Session,
    deployment_id: str,
) -> Deployment:

    return start_deployment(
        db=db,
        deployment_id=deployment_id,
        force=True,
    )


def recover_deployment_runtimes(db: Session) -> dict:

    interrupted = db.scalars(
        select(Deployment).where(
            Deployment.status.in_([
                "starting",
                "running",
                "stopping",
            ])
        )
    ).all()

    recovered = 0
    failed = 0
    stopped = 0

    for deployment in interrupted:

        now = datetime.now(timezone.utc)

        if deployment.status == "stopping":
            try:
                deployment_runtime.deactivate(deployment.id)
                deployment.status = "stopped"
                deployment.stopped_at = now
                deployment.last_error = None
                deployment.updated_at = now
                stopped += 1
            except Exception:
                logger.exception(
                    "Could not finish stopping deployment %s",
                    deployment.id,
                )
                deployment.status = "failed"
                deployment.last_error = (
                    "Could not complete runtime recovery while stopping. "
                    "Check the serving controller and container state."
                )
                deployment.updated_at = now
                failed += 1
            continue

        try:
            deployment_runtime.activate(
                deployment_id=deployment.id,
                model_name=deployment.model_name,
                model_version=deployment.model_version,
                resource_profile=deployment.resource_profile,
            )

            deployment.status = "running"
            deployment.started_at = now
            deployment.last_error = None
            deployment.updated_at = now
            recovered += 1

        except Exception:

            logger.exception(
                "Could not recover deployment %s",
                deployment.id,
            )

            # A controller outage must not prevent the API from starting.
            try:
                deployment_runtime.deactivate(deployment.id)
            except Exception:
                logger.exception(
                    "Could not clean up serving container for deployment %s",
                    deployment.id,
                )

            deployment.status = "failed"
            deployment.last_error = (
                "Runtime recovery failed. Check the API, MLflow, "
                "object-storage, and serving-controller logs."
            )
            deployment.updated_at = now
            failed += 1

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {
        "recovered": recovered,
        "failed": failed,
        "stopped": stopped,
    }