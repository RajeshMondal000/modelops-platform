"""Authenticated HTTP client for the internal ModelOps serving controller."""

from __future__ import annotations

import logging
from typing import Any

import httpx

from app.core.config import settings

logger = logging.getLogger("modelops.serving_controller_client")


class ServingControllerError(RuntimeError):
    """Base exception for serving-controller communication failures."""


class ServingControllerNotFoundError(ServingControllerError):
    pass


class ServingControllerConflictError(ServingControllerError):
    pass


class ServingControllerUnavailableError(ServingControllerError):
    pass


class ServingControllerClient:
    """Small allowlisted client; it never talks to the Docker socket directly."""

    def __init__(
        self,
        base_url: str | None = None,
        token: str | None = None,
        timeout_seconds: float | None = None,
    ) -> None:
        self.base_url = (base_url or settings.serving_controller_url).rstrip("/")
        self.token = token if token is not None else settings.serving_controller_token
        self.timeout_seconds = (
            timeout_seconds
            if timeout_seconds is not None
            else settings.serving_controller_timeout_seconds
        )

    def _request(
        self,
        method: str,
        path: str,
        *,
        payload: dict[str, Any] | None = None,
        params: dict[str, Any] | None = None,
    ) -> dict[str, Any] | list[dict[str, Any]]:
        if not self.base_url:
            raise ServingControllerUnavailableError(
                "SERVING_CONTROLLER_URL is not configured."
            )
        if not self.token:
            raise ServingControllerUnavailableError(
                "SERVING_CONTROLLER_TOKEN is not configured for the API service."
            )

        try:
            with httpx.Client(
                base_url=self.base_url,
                timeout=self.timeout_seconds,
                follow_redirects=False,
            ) as client:
                response = client.request(
                    method=method,
                    url=path,
                    headers={
                        "Accept": "application/json",
                        "X-ModelOps-Controller-Token": self.token,
                    },
                    json=payload,
                    params=params,
                )
        except httpx.TimeoutException as exc:
            raise ServingControllerUnavailableError(
                "The serving controller request timed out."
            ) from exc
        except httpx.HTTPError as exc:
            logger.warning("Serving controller request failed: %s", exc)
            raise ServingControllerUnavailableError(
                "Could not communicate with the serving controller."
            ) from exc

        try:
            body = response.json() if response.content else {}
        except ValueError:
            body = {}

        if response.status_code == 404:
            raise ServingControllerNotFoundError(
                str(body.get("detail", "Managed serving container not found."))
                if isinstance(body, dict)
                else "Managed serving container not found."
            )

        if response.status_code == 409:
            raise ServingControllerConflictError(
                str(body.get("detail", "Serving container operation conflicts with its current state."))
                if isinstance(body, dict)
                else "Serving container operation conflicts with its current state."
            )

        if response.status_code in {401, 403}:
            logger.error(
                "Serving controller rejected API authentication (HTTP %s).",
                response.status_code,
            )
            raise ServingControllerUnavailableError(
                "The serving controller rejected its API credentials. "
                "Check SERVING_CONTROLLER_TOKEN in the API and controller services."
            )

        if not response.is_success:
            detail = (
                body.get("detail")
                if isinstance(body, dict)
                else None
            )
            logger.warning(
                "Serving controller returned HTTP %s: %s",
                response.status_code,
                detail or "no detail",
            )
            raise ServingControllerUnavailableError(
                f"Serving controller operation failed (HTTP {response.status_code})."
            )

        if not isinstance(body, (dict, list)):
            raise ServingControllerUnavailableError(
                "The serving controller returned an invalid response."
            )
        return body

    def create_deployment(
        self,
        deployment_id: str,
        model_name: str,
        model_version: int,
        resource_profile: str = "standard",
    ) -> dict[str, Any]:
        result = self._request(
            "POST",
            "/v1/deployments",
            payload={
                "deployment_id": deployment_id,
                "model_name": model_name,
                "model_version": model_version,
                "resource_profile": resource_profile,
            },
        )
        assert isinstance(result, dict)
        return result

    def get_deployment(self, deployment_id: str) -> dict[str, Any]:
        result = self._request("GET", f"/v1/deployments/{deployment_id}")
        assert isinstance(result, dict)
        return result

    def list_deployments(self) -> list[dict[str, Any]]:
        result = self._request("GET", "/v1/deployments")
        if isinstance(result, list):
            return result
        items = result.get("items", [])
        return items if isinstance(items, list) else []

    def start_deployment(self, deployment_id: str) -> dict[str, Any]:
        result = self._request("POST", f"/v1/deployments/{deployment_id}/start")
        assert isinstance(result, dict)
        return result

    def stop_deployment(self, deployment_id: str) -> dict[str, Any]:
        result = self._request("POST", f"/v1/deployments/{deployment_id}/stop")
        assert isinstance(result, dict)
        return result

    def restart_deployment(self, deployment_id: str) -> dict[str, Any]:
        result = self._request("POST", f"/v1/deployments/{deployment_id}/restart")
        assert isinstance(result, dict)
        return result

    def delete_deployment(self, deployment_id: str) -> dict[str, Any]:
        result = self._request("DELETE", f"/v1/deployments/{deployment_id}")
        assert isinstance(result, dict)
        return result

    def get_deployment_metrics(
        self,
        deployment_id: str,
    ) -> dict[str, Any]:
        result = self._request(
            "GET",
            f"/v1/deployments/{deployment_id}/metrics",
        )

        assert isinstance(result, dict)
        return result

    def get_deployment_logs(
        self,
        deployment_id: str,
        tail: int = 200,
    ) -> dict[str, Any]:
        if not 1 <= tail <= 500:
            raise ValueError("Log tail must be between 1 and 500.")

        result = self._request(
            "GET",
            f"/v1/deployments/{deployment_id}/logs",
            params={"tail": tail},
        )

        assert isinstance(result, dict)
        return result


serving_controller_client = ServingControllerClient()
