from fastapi.testclient import TestClient

from app.main import create_app


TOKEN = "test-controller-token"
DEPLOYMENT_ID = "12345678-1234-5678-1234-567812345678"
CONTAINER_NAME = f"modelops-serving-{DEPLOYMENT_ID}"


class FakeObservabilityEngine:
    connected = True

    def __init__(self, state: str = "running"):
        self.state = state
        self.stats_calls = 0

    async def inspect_container(self, name: str):
        assert name == CONTAINER_NAME
        return {
            "Id": "a" * 64,
            "Created": "2026-12-01T00:00:00Z",
            "Config": {
                "Image": "modelops-serving:0.1.0",
                "Labels": {
                    "com.modelops.managed": "true",
                    "com.modelops.role": "model-serving",
                    "com.modelops.deployment_id": DEPLOYMENT_ID,
                    "com.modelops.model_name": "demo-model",
                    "com.modelops.model_version": "3",
                    "com.modelops.resource_profile": "small",
                },
            },
            "HostConfig": {
                "Memory": 512 * 1024 * 1024,
                "NanoCpus": 500_000_000,
                "PidsLimit": 64,
            },
            "State": {
                "Status": self.state,
                "Running": self.state == "running",
                "Health": {
                    "Status": "healthy" if self.state == "running" else "unhealthy",
                },
                "ExitCode": 0 if self.state == "running" else 137,
                "StartedAt": "2026-12-01T00:01:00Z",
            },
        }

    async def get_container_stats(self, name: str):
        assert name == CONTAINER_NAME
        self.stats_calls += 1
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
                "limit": 512 * 1024 * 1024,
                "stats": {
                    "inactive_file": 16 * 1024 * 1024,
                },
            },
            "pids_stats": {
                "current": 9,
            },
            "networks": {
                "eth0": {
                    "rx_bytes": 1024,
                    "tx_bytes": 2048,
                },
            },
        }



def _metrics_response(engine: FakeObservabilityEngine):
    app = create_app(
        engine_client=engine,
        controller_token=TOKEN,
    )

    with TestClient(app) as client:
        return client.get(
            f"/v1/deployments/{DEPLOYMENT_ID}/metrics",
            headers={"X-ModelOps-Controller-Token": TOKEN},
        )


def test_metrics_endpoint_returns_resource_metrics_and_runtime_metadata():
    engine = FakeObservabilityEngine()

    response = _metrics_response(engine)

    assert response.status_code == 200
    payload = response.json()

    assert payload["deployment_id"] == DEPLOYMENT_ID
    assert payload["available"] is True
    assert payload["runtime_state"] == "running"
    assert payload["health"] == "healthy"
    assert payload["ready"] is True

    assert payload["cpu_percent"] == 40.0
    assert payload["memory_usage_bytes"] == 64 * 1024 * 1024
    assert payload["memory_limit_bytes"] == 512 * 1024 * 1024
    assert payload["memory_percent"] == 12.5
    assert payload["pids_current"] == 9
    assert payload["pids_limit"] == 64
    assert payload["network_rx_bytes"] == 1024
    assert payload["network_tx_bytes"] == 2048

    assert payload["container_name"] == CONTAINER_NAME
    assert payload["container_id"] == "a" * 64
    assert payload["image"] == "modelops-serving:0.1.0"
    assert payload["container_created_at"] == "2026-12-01T00:00:00Z"
    assert payload["container_started_at"] == "2026-12-01T00:01:00Z"
    assert payload["container_exit_code"] == 0
    assert payload["cpu_limit_nanos"] == 500_000_000
    assert engine.stats_calls == 1


def test_stopped_container_keeps_runtime_metadata_without_sampling_stats():
    engine = FakeObservabilityEngine(state="exited")

    response = _metrics_response(engine)

    assert response.status_code == 200
    payload = response.json()

    assert payload["available"] is False
    assert payload["runtime_state"] == "exited"
    assert payload["ready"] is False
    assert payload["cpu_percent"] is None
    assert payload["memory_usage_bytes"] is None
    assert payload["container_name"] == CONTAINER_NAME
    assert payload["container_exit_code"] == 137
    assert payload["cpu_limit_nanos"] == 500_000_000
    assert engine.stats_calls == 0
