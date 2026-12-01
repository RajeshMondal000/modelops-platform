import logging

from dataclasses import dataclass
from datetime import datetime, timezone
from threading import RLock

from app.core.config import settings
from app.services.inference_service import load_inference_bundle


logger = logging.getLogger("modelops.deployment_runtime")


class DeploymentRuntimeCapacityError(RuntimeError):
    pass


class DeploymentRuntimeBusyError(RuntimeError):
    pass


@dataclass
class ActiveDeployment:
    deployment_id: str
    model_name: str
    model_version: str
    model: object
    artifact: dict
    activated_at: datetime


class DeploymentRuntimeManager:

    def __init__(self, max_active_deployments: int):
        self.max_active_deployments = max_active_deployments
        self._active: dict[str, ActiveDeployment] = {}
        self._starting: set[str] = set()
        self._lock = RLock()

    def activate(
        self,
        deployment_id: str,
        model_name: str,
        model_version: str,
    ) -> ActiveDeployment:

        with self._lock:

            existing = self._active.get(deployment_id)

            if (
                existing is not None
                and existing.model_name == model_name
                and existing.model_version == str(model_version)
            ):
                return existing

            if deployment_id in self._starting:
                raise DeploymentRuntimeBusyError(
                    "This deployment is already being activated."
                )

            if len(self._active) + len(self._starting) >= self.max_active_deployments:
                raise DeploymentRuntimeCapacityError(
                    "The active deployment limit has been reached. "
                    "Stop another deployment or increase "
                    "MAX_ACTIVE_DEPLOYMENTS."
                )

            self._starting.add(deployment_id)

        try:
            # This validates that the registered version is READY and
            # not archived, then loads both the model and preprocessor.
            model, artifact = load_inference_bundle(
                model_name=model_name,
                version=int(model_version),
            )

            entry = ActiveDeployment(
                deployment_id=deployment_id,
                model_name=model_name,
                model_version=str(model_version),
                model=model,
                artifact=artifact,
                activated_at=datetime.now(timezone.utc),
            )

            with self._lock:
                self._active[deployment_id] = entry

            logger.info(
                "Activated deployment %s using %s version %s",
                deployment_id,
                model_name,
                model_version,
            )

            return entry

        finally:
            with self._lock:
                self._starting.discard(deployment_id)

    def deactivate(self, deployment_id: str) -> bool:

        with self._lock:
            entry = self._active.pop(deployment_id, None)

        if entry is not None:
            logger.info(
                "Deactivated deployment %s",
                deployment_id,
            )
            return True

        return False

    def get_bundle(
        self,
        deployment_id: str,
    ) -> tuple | None:

        with self._lock:
            entry = self._active.get(deployment_id)

            if entry is None:
                return None

            return entry.model, entry.artifact

    def is_active(self, deployment_id: str) -> bool:

        with self._lock:
            return deployment_id in self._active

    def active_count(self) -> int:

        with self._lock:
            return len(self._active)

    def clear(self) -> None:
        """
        Clear runtime state. Primarily useful for test isolation.
        """
        with self._lock:
            self._active.clear()
            self._starting.clear()


deployment_runtime = DeploymentRuntimeManager(
    max_active_deployments=settings.max_active_deployments
)