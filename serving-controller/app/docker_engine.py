import json
import re
from typing import Any
from urllib.parse import quote

import httpx


class DockerEngineError(RuntimeError):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.message = message


class DockerEngineClient:
    """Small client for the restricted Docker API guard.

    It intentionally exposes only the container operations required by
    ModelOps. It does not provide a generic Docker API passthrough.
    """

    def __init__(self, base_url: str, timeout_seconds: float = 20.0):
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds
        self._client: httpx.AsyncClient | None = None
        self._api_prefix: str | None = None
        self.server_version: dict[str, Any] | None = None

    @property
    def connected(self) -> bool:
        return self._client is not None and self._api_prefix is not None

    async def connect(self) -> None:
        if self.connected:
            return

        self._client = httpx.AsyncClient(
            base_url=self.base_url,
            timeout=self.timeout_seconds,
        )
        try:
            response = await self._client.get("/version")
            response.raise_for_status()
            payload = response.json()
            api_version = str(payload.get("ApiVersion", ""))
            if not re.fullmatch(r"\d+\.\d+", api_version):
                raise RuntimeError("Docker Engine returned an invalid API version.")
            self.server_version = payload
            self._api_prefix = f"/v{api_version}"
        except Exception:
            await self._client.aclose()
            self._client = None
            self._api_prefix = None
            raise

    async def close(self) -> None:
        if self._client is not None:
            await self._client.aclose()
        self._client = None
        self._api_prefix = None

    async def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
    ) -> httpx.Response:
        if not self.connected or self._client is None or self._api_prefix is None:
            raise DockerEngineError(503, "Docker API guard is not connected.")

        response = await self._client.request(
            method,
            f"{self._api_prefix}{path}",
            params=params,
            json=json_body,
        )

        # Docker uses 304 for operations such as starting an already-running
        # container or stopping an already-stopped container.
        if response.status_code == 304:
            return response

        if not 200 <= response.status_code < 300:
            try:
                body = response.json()
                message = str(body.get("message") or body)
            except Exception:
                message = response.text or "Docker Engine request failed."
            raise DockerEngineError(response.status_code, message[:1000])

        return response

    @staticmethod
    def _container_path(container_name: str) -> str:
        return f"/containers/{quote(container_name, safe='') }"

    async def create_container(
        self,
        container_name: str,
        config: dict[str, Any],
    ) -> str:
        response = await self._request(
            "POST",
            "/containers/create",
            params={"name": container_name},
            json_body=config,
        )
        payload = response.json()
        container_id = payload.get("Id")
        if not isinstance(container_id, str) or not container_id:
            raise DockerEngineError(502, "Docker Engine did not return a container ID.")
        return container_id

    async def inspect_container(self, container_name: str) -> dict[str, Any]:
        response = await self._request(
            "GET",
            f"{self._container_path(container_name)}/json",
        )
        return response.json()

    async def get_container_stats(
        self,
        container_name: str,
    ) -> dict[str, Any]:
        response = await self._request(
            "GET",
            f"{self._container_path(container_name)}/stats",
            params={"stream": "false"},
        )

        payload = response.json()

        if not isinstance(payload, dict):
            raise DockerEngineError(
                502,
                "Docker Engine returned invalid container statistics.",
            )

        return payload

    async def get_container_logs(
        self,
        container_name: str,
        tail: int = 200,
    ) -> bytes:
        if not 1 <= tail <= 500:
            raise ValueError("Log tail must be between 1 and 500.")

        response = await self._request(
            "GET",
            f"{self._container_path(container_name)}/logs",
            params={
                "stdout": "1",
                "stderr": "1",
                "timestamps": "1",
                "tail": str(tail),
            },
        )

        return response.content

    async def list_containers(self) -> list[dict[str, Any]]:
        filters = {
            "label": [
                "com.modelops.managed=true",
                "com.modelops.role=model-serving",
            ]
        }
        response = await self._request(
            "GET",
            "/containers/json",
            params={"all": "true", "filters": json.dumps(filters)},
        )
        payload = response.json()
        return payload if isinstance(payload, list) else []

    async def start_container(self, container_name: str) -> None:
        await self._request(
            "POST",
            f"{self._container_path(container_name)}/start",
        )

    async def stop_container(self, container_name: str, timeout: int) -> None:
        await self._request(
            "POST",
            f"{self._container_path(container_name)}/stop",
            params={"t": timeout},
        )

    async def restart_container(self, container_name: str, timeout: int) -> None:
        await self._request(
            "POST",
            f"{self._container_path(container_name)}/restart",
            params={"t": timeout},
        )

    async def remove_container(self, container_name: str) -> None:
        await self._request(
            "DELETE",
            self._container_path(container_name),
            params={"force": "false", "v": "false"},
        )
