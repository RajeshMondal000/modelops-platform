
import asyncio
import copy
from uuid import uuid4

from fastapi.testclient import TestClient

from app.docker_engine import DockerEngineError
from app.main import create_app


class FakeDockerEngine:
    connected = True

    def __init__(self):
        self.containers = {}

    async def inspect_container(self, name):
        if name not in self.containers:
            raise DockerEngineError(404, "Container not found.")

        return copy.deepcopy(self.containers[name])

    async def create_container(self, name, payload):
        if name in self.containers:
            raise DockerEngineError(409, "Container already exists.")

        deployment_id = payload["Labels"]["com.modelops.deployment_id"]

        self.containers[name] = {
            "Id": f"fake-container-{deployment_id}",
            "Created": "2026-12-01T12:00:00Z",
            "Config": {
                "Image": payload["Image"],
                "Labels": copy.deepcopy(payload["Labels"]),
            },
            "HostConfig": copy.deepcopy(payload["HostConfig"]),
            "State": {
                "Status": "created",
                "Health": None,
                "ExitCode": 0,
                "StartedAt": None,
            },
        }

    async def list_containers(self):
        return [
            {
                "Labels": item["Config"]["Labels"],
            }
            for item in self.containers.values()
        ]

    async def start_container(self, name):
        item = self.containers[name]
        item["State"]["Status"] = "running"
        item["State"]["Health"] = {"Status": "healthy"}
        item["State"]["StartedAt"] = "2026-12-01T12:01:00Z"

    async def stop_container(self, name, timeout):
        item = self.containers[name]
        item["State"]["Status"] = "exited"
        item["State"]["Health"] = None
        item["State"]["ExitCode"] = 0

    async def restart_container(self, name, timeout):
        await self.start_container(name)

    async def remove_container(self, name):
        if name not in self.containers:
            raise DockerEngineError(404, "Container not found.")

        del self.containers[name]

    async def get_container_stats(self, name):
        return {
            "cpu_stats": {
                "cpu_usage": {
                    "total_usage": 300,
                    "percpu_usage": [150, 150],
                },
                "system_cpu_usage": 2000,
                "online_cpus": 2,
            },
            "precpu_stats": {
                "cpu_usage": {
                    "total_usage": 100,
                },
                "system_cpu_usage": 1000,
            },
            "memory_stats": {
                "usage": 80 * 1024 * 1024,
                "stats": {
                    "inactive_file": 16 * 1024 * 1024,
                },
            },
            "pids_stats": {
                "current": 8,
            },
            "networks": {
                "eth0": {
                    "rx_bytes": 1024,
                    "tx_bytes": 2048,
                },
            },
        }

    async def get_container_logs(self, name, tail=200):
        message = b"Model loaded successfully.\n"

        # Docker multiplexed stdout frame.
        return (
            bytes([1, 0, 0, 0])
            + len(message).to_bytes(4, "big")
            + message
        )


def test_controller_full_deployment_lifecycle():
    engine = FakeDockerEngine()
    app = create_app(
        engine_client=engine,  # type: ignore[arg-type]
        controller_token="ci-test-token",
    )

    deployment_id = str(uuid4())

    headers = {
        "X-ModelOps-Controller-Token": "ci-test-token",
    }

    with TestClient(app) as client:

        # Controller endpoints must require authentication.
        unauthorized = client.get(
            f"/v1/deployments/{deployment_id}/metrics",
        )
        assert unauthorized.status_code == 401

        # Create a serving container with its selected profile.
        created = client.post(
            "/v1/deployments",
            headers=headers,
            json={
                "deployment_id": deployment_id,
                "model_name": "demo-model",
                "model_version": 1,
                "resource_profile": "small",
            },
        )

        assert created.status_code == 201
        assert created.json()["state"] == "created"
        assert created.json()["resource_profile"] == "small"

        # List managed containers.
        listing = client.get(
            "/v1/deployments",
            headers=headers,
        )

        assert listing.status_code == 200
        assert listing.json()["total"] == 1

        # Start the container.
        started = client.post(
            f"/v1/deployments/{deployment_id}/start",
            headers=headers,
        )

        assert started.status_code == 200
        assert started.json()["state"] == "running"
        assert started.json()["ready"] is True

        # Retrieve resource metrics.
        metrics = client.get(
            f"/v1/deployments/{deployment_id}/metrics",
            headers=headers,
        )

        assert metrics.status_code == 200
        assert metrics.json()["available"] is True
        assert metrics.json()["cpu_percent"] == 40.0
        assert metrics.json()["memory_percent"] == 12.5
        assert metrics.json()["pids_current"] == 8

        # Retrieve bounded container logs.
        logs = client.get(
            f"/v1/deployments/{deployment_id}/logs?tail=50",
            headers=headers,
        )

        assert logs.status_code == 200
        assert logs.json()["tail"] == 50
        assert "Model loaded successfully." in logs.json()["logs"]

        # Restart the container.
        restarted = client.post(
            f"/v1/deployments/{deployment_id}/restart",
            headers=headers,
        )

        assert restarted.status_code == 200
        assert restarted.json()["state"] == "running"

        # Stop the container.
        stopped = client.post(
            f"/v1/deployments/{deployment_id}/stop",
            headers=headers,
        )

        assert stopped.status_code == 200
        assert stopped.json()["state"] == "exited"

        # Remove only after it has stopped.
        deleted = client.delete(
            f"/v1/deployments/{deployment_id}",
            headers=headers,
        )

        assert deleted.status_code == 200
        assert deleted.json()["success"] is True

        missing = client.get(
            f"/v1/deployments/{deployment_id}",
            headers=headers,
        )

        assert missing.status_code == 404
