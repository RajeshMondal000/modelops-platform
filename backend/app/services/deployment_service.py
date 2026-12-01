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
    """
    Disable a configured deployment definition.

    Stage 2B will connect this lifecycle operation to the
    actual serving runtime.
    """

    deployment = get_deployment(
        db,
        deployment_id,
    )

    if deployment.status == "stopped":
        return deployment

    if deployment.status != "configured":

        raise DeploymentConflictError(
            f"Cannot stop a deployment in state '{deployment.status}'."
        )

    now = datetime.now(timezone.utc)

    deployment.status = "stopped"
    deployment.stopped_at = now
    deployment.updated_at = now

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