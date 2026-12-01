"""Container-backed deployment runtime manager.

The API communicates with the serving controller over its authenticated
internal HTTP API. It never mounts or accesses /var/run/docker.sock.
"""

from __future__ import annotations

import logging
from threading import RLock
from time import monotonic, perf_counter, sleep
from typing import Any
from uuid import UUID

import httpx

from app.core.config import settings
from app.services.controller_client import (
    ServingControllerClient,
    ServingControllerError,
    ServingControllerConflictError,
    ServingControllerNotFoundError,
    ServingControllerUnavailableError,
    serving_controller_client,
)
from app.services.inference_service import (
    InferenceConflictError,
    InferenceNotFoundError,
    InferenceUnavailableError,
)

logger = logging.getLogger("modelops.deployment_runtime")


class DeploymentRuntimeCapacityError(RuntimeError):
    """Retained for compatibility with older callers; containers are host-limited."""


class DeploymentRuntimeBusyError(RuntimeError):
    pass


class DeploymentRuntimeManager:
    def __init__(self, controller: ServingControllerClient | None = None) -> None:
        self.controller = controller or serving_controller_client
        self._starting: set[str] = set()
        self._lock = RLock()

    @staticmethod
    def endpoint_for(deployment_id: str) -> str:
        deployment_uuid = str(UUID(deployment_id))
        return f"http://deployment-{deployment_uuid}:8000"

    def _wait_until_ready(
        self,
        deployment_id: str,
        model_name: str,
        model_version: str,
    ) -> dict[str, Any]:
        endpoint = self.endpoint_for(deployment_id)
        deadline = monotonic() + settings.serving_readiness_timeout_seconds
        last_problem = "The serving process has not become ready yet."

        while monotonic() < deadline:
            container = self.controller.get_deployment(deployment_id)
            state = container.get("state")

            if state in {"exited", "dead"}:
                raise InferenceUnavailableError(
                    "The model-serving container exited before becoming ready. "
                    "Inspect the container and serving-controller logs."
                )

            if state == "running":
                try:
                    response = httpx.get(
                        f"{endpoint}/health/ready",
                        timeout=3.0,
                        follow_redirects=False,
                    )
                    if response.status_code == 200:
                        health = response.json()
                        if (
                            health.get("status") == "ready"
                            and health.get("model_name") == model_name
                            and str(health.get("model_version")) == str(model_version)
                        ):
                            return container
                        raise InferenceConflictError(
                            "The serving container became ready with a different model identity."
                        )
                    last_problem = f"Model readiness returned HTTP {response.status_code}."
                except httpx.RequestError as exc:
                    last_problem = str(exc)

            sleep(settings.serving_readiness_poll_interval_seconds)

        logger.warning(
            "Deployment %s did not become ready: %s",
            deployment_id,
            last_problem,
        )
        raise InferenceUnavailableError(
            "The model-serving container did not become ready within "
            f"{settings.serving_readiness_timeout_seconds} seconds. "
            "Check MLflow, object storage, and serving-container logs."
        )

    def activate(
        self,
        deployment_id: str,
        model_name: str,
        model_version: str,
        resource_profile: str = "standard",
    ) -> dict[str, Any]:
        deployment_id = str(UUID(deployment_id))

        with self._lock:
            if deployment_id in self._starting:
                raise DeploymentRuntimeBusyError(
                    "This deployment is already being activated."
                )
            self._starting.add(deployment_id)

        try:
            self.controller.create_deployment(
                deployment_id=deployment_id,
                model_name=model_name,
                model_version=int(model_version),
                resource_profile=resource_profile,
            )
            # Controller start is idempotent and is required because create
            # intentionally creates the container without starting it.
            self.controller.start_deployment(deployment_id)
            container = self._wait_until_ready(
                deployment_id=deployment_id,
                model_name=model_name,
                model_version=str(model_version),
            )
            logger.info(
                "Serving container ready for deployment %s (%s v%s)",
                deployment_id,
                model_name,
                model_version,
            )
            return container

        except ServingControllerNotFoundError as exc:
            raise InferenceNotFoundError(str(exc)) from exc
        except ServingControllerConflictError as exc:
            raise InferenceConflictError(str(exc)) from exc
        except ServingControllerUnavailableError as exc:
            raise InferenceUnavailableError(str(exc)) from exc
        finally:
            with self._lock:
                self._starting.discard(deployment_id)

    def deactivate(self, deployment_id: str) -> bool:
        deployment_id = str(UUID(deployment_id))
        try:
            container = self.controller.get_deployment(deployment_id)
            if container.get("state") == "running":
                self.controller.stop_deployment(deployment_id)
            return True
        except ServingControllerNotFoundError:
            return False
        except ServingControllerConflictError as exc:
            raise InferenceConflictError(str(exc)) from exc
        except ServingControllerUnavailableError as exc:
            raise InferenceUnavailableError(str(exc)) from exc

    def remove(self, deployment_id: str) -> bool:
        deployment_id = str(UUID(deployment_id))
        try:
            container = self.controller.get_deployment(deployment_id)
            if container.get("state") == "running":
                self.controller.stop_deployment(deployment_id)
            self.controller.delete_deployment(deployment_id)
            return True
        except ServingControllerNotFoundError:
            return False
        except ServingControllerConflictError as exc:
            raise InferenceConflictError(str(exc)) from exc
        except ServingControllerUnavailableError as exc:
            raise InferenceUnavailableError(str(exc)) from exc

    def get_runtime_info(self, deployment_id: str) -> dict[str, Any]:
        deployment_id = str(UUID(deployment_id))
        try:
            return self.controller.get_deployment(deployment_id)
        except ServingControllerNotFoundError as exc:
            raise InferenceNotFoundError(str(exc)) from exc
        except ServingControllerUnavailableError as exc:
            raise InferenceUnavailableError(str(exc)) from exc

    def get_metrics(
        self,
        deployment_id: str,
    ) -> dict[str, Any]:
        deployment_id = str(UUID(deployment_id))

        try:
            return self.controller.get_deployment_metrics(
                deployment_id,
            )

        except ServingControllerNotFoundError as exc:
            raise InferenceNotFoundError(str(exc)) from exc

        except ServingControllerConflictError as exc:
            raise InferenceConflictError(str(exc)) from exc

        except ServingControllerUnavailableError as exc:
            raise InferenceUnavailableError(str(exc)) from exc

    def get_logs(
        self,
        deployment_id: str,
        tail: int = 200,
    ) -> dict[str, Any]:
        deployment_id = str(UUID(deployment_id))

        try:
            return self.controller.get_deployment_logs(
                deployment_id,
                tail=tail,
            )

        except ServingControllerNotFoundError as exc:
            raise InferenceNotFoundError(str(exc)) from exc

        except ServingControllerConflictError as exc:
            raise InferenceConflictError(str(exc)) from exc

        except ServingControllerUnavailableError as exc:
            raise InferenceUnavailableError(str(exc)) from exc

    def is_active(self, deployment_id: str) -> bool:
        try:
            info = self.get_runtime_info(deployment_id)
            if info.get("state") != "running":
                return False
            response = httpx.get(
                f"{self.endpoint_for(deployment_id)}/health/ready",
                timeout=3.0,
                follow_redirects=False,
            )
            return response.status_code == 200 and response.json().get("status") == "ready"
        except (
            InferenceNotFoundError,
            InferenceUnavailableError,
            httpx.HTTPError,
            ValueError,
        ):
            return False

    def predict(
        self,
        deployment_id: str,
        records: list[dict[str, Any]],
    ) -> tuple[dict[str, Any], float]:
        deployment_id = str(UUID(deployment_id))
        if not self.is_active(deployment_id):
            raise InferenceUnavailableError(
                "The deployment's model-serving container is not ready."
            )

        started = perf_counter()
        try:
            response = httpx.post(
                f"{self.endpoint_for(deployment_id)}/predict",
                json={"records": records},
                timeout=settings.serving_prediction_timeout_seconds,
                follow_redirects=False,
            )
        except httpx.TimeoutException as exc:
            raise InferenceUnavailableError(
                "The serving container prediction request timed out."
            ) from exc
        except httpx.HTTPError as exc:
            raise InferenceUnavailableError(
                "Could not reach the model-serving container."
            ) from exc

        latency_ms = (perf_counter() - started) * 1000
        try:
            body = response.json()
        except ValueError as exc:
            raise InferenceUnavailableError(
                "The model-serving container returned an invalid response."
            ) from exc

        if response.status_code == 422:
            detail = body.get("detail", "Invalid prediction input.")
            raise ValueError(str(detail))
        if response.status_code == 409:
            detail = body.get("detail", "Model serving is not available for this deployment.")
            raise InferenceConflictError(str(detail))
        if response.status_code == 404:
            raise InferenceNotFoundError(
                "The model-serving prediction endpoint was not found."
            )
        if not response.is_success:
            logger.warning(
                "Prediction from deployment %s failed with HTTP %s",
                deployment_id,
                response.status_code,
            )
            raise InferenceUnavailableError(
                f"The model-serving request failed (HTTP {response.status_code})."
            )
        if not isinstance(body, dict):
            raise InferenceUnavailableError(
                "The model-serving container returned an invalid prediction payload."
            )
        return body, latency_ms

    # Compatibility helpers. The model bundle now lives only in the serving
    # container; callers must use predict() rather than access a local bundle.
    def get_bundle(self, deployment_id: str):
        return None

    def active_count(self) -> int:
        try:
            return sum(
                1 for item in self.controller.list_deployments()
                if item.get("state") == "running" and item.get("ready") is True
            )
        except ServingControllerError:
            return 0

    def clear(self) -> None:
        # There is no in-process model cache to clear in container mode.
        with self._lock:
            self._starting.clear()


deployment_runtime = DeploymentRuntimeManager()
