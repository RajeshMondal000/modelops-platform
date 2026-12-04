from types import SimpleNamespace

import pytest

from app.services.deployment_runtime import (
    DeploymentRuntimeBusyError,
    deployment_runtime,
)
from app.services.inference_service import InferenceUnavailableError


def authenticate(client, pairing_code, origin):

    response = client.post(
        "/api/v1/auth/pair",
        json={
            "pairing_code": pairing_code,
        },
        headers={
            "Origin": origin,
        },
    )

    assert response.status_code == 200

    return {
        "Authorization": (
            f"Bearer {response.json()['access_token']}"
        )
    }


def mock_mlflow(
    monkeypatch,
    model_status="READY",
    tags=None,
):

    model_version = SimpleNamespace(
        status=model_status,
        version="1",
        tags=tags or {},
        run_id="mlflow-run-123",
    )

    class FakeMLflowClient:

        def get_model_version(
            self,
            name,
            version,
        ):

            assert name == "test-model"
            assert version == "1"

            return model_version

    monkeypatch.setattr(
        "app.services.deployment_service.get_mlflow_client",
        lambda: FakeMLflowClient(),
    )

    return model_version


def create_payload(
    name="test-deployment",
    environment="development",
    resource_profile="standard",
):

    return {
        "name": name,
        "model_name": "test-model",
        "model_version": 1,
        "environment": environment,
        "description": "Deployment lifecycle test",
        "resource_profile": resource_profile,
    }


def create_deployment(
    client,
    headers,
    name="test-deployment",
    environment="development",
    resource_profile="standard",
):

    return client.post(
        "/api/v1/deployments",
        headers=headers,
        json=create_payload(
            name=name,
            environment=environment,
            resource_profile=resource_profile,
        ),
    )


def patch_deployment_runtime(monkeypatch):
    active = {}
    activations = []
    prediction_calls = []

    def activate(
        deployment_id,
        model_name,
        model_version,
        resource_profile="standard",
    ):
        activations.append(
            (deployment_id, model_name, model_version, resource_profile)
        )
        active[deployment_id] = True

        return {
            "state": "running",
            "ready": True,
        }

    def deactivate(deployment_id):
        return active.pop(deployment_id, None) is not None

    def is_active(deployment_id):
        return deployment_id in active

    def predict(deployment_id, records):
        prediction_calls.append({
            "deployment_id": deployment_id,
            "records": records,
        })

        return (
            {
                "model_name": "test-model",
                "version": "1",
                "alias": None,
                "task_type": "classification",
                "target_column": "Survived",
                "rows_predicted": len(records),
                "predictions": [
                    {
                        "prediction": 1,
                        "probabilities": None,
                    }
                    for _ in records
                ],
                "monitoring": {
                    "feature_columns": ["numeric__feature"],
                    "feature_rows": [
                        [1.0] for _ in records
                    ],
                },
            },
            2.5,
        )

    monkeypatch.setattr(
        deployment_runtime,
        "activate",
        activate,
    )

    monkeypatch.setattr(
        deployment_runtime,
        "deactivate",
        deactivate,
    )

    monkeypatch.setattr(
        deployment_runtime,
        "is_active",
        is_active,
    )

    monkeypatch.setattr(
        deployment_runtime,
        "predict",
        predict,
    )

    return active, activations, prediction_calls


def patch_noop_container_operations(monkeypatch):
    """Use when a test does not create a real serving container."""

    monkeypatch.setattr(
        deployment_runtime,
        "deactivate",
        lambda deployment_id: False,
    )

    monkeypatch.setattr(
        deployment_runtime,
        "remove",
        lambda deployment_id: False,
    )


def test_deployments_require_authentication(runtime_client):

    client, _ = runtime_client

    response = client.get(
        "/api/v1/deployments"
    )

    assert response.status_code == 401
    
    unauthenticated_metrics = client.get(
        "/api/v1/deployments/"
        "12345678-1234-5678-1234-567812345678/metrics"
    )

    assert unauthenticated_metrics.status_code == 401

    unauthenticated_logs = client.get(
        "/api/v1/deployments/"
        "12345678-1234-5678-1234-567812345678/logs"
    )

    assert unauthenticated_logs.status_code == 401


def test_create_list_and_get_deployment(
    runtime_client,
    allowed_origin,
    monkeypatch,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    mock_mlflow(monkeypatch)

    response = create_deployment(
        client,
        headers,
        name="titanic-production",
        environment="production",
    )

    assert response.status_code == 201

    deployment = response.json()

    assert deployment["name"] == "titanic-production"
    assert deployment["model_name"] == "test-model"
    assert deployment["model_version"] == "1"
    assert deployment["model_uri"] == "models:/test-model/1"
    assert deployment["mlflow_run_id"] == "mlflow-run-123"
    assert deployment["environment"] == "production"
    assert deployment["status"] == "configured"

    # List deployments with filters.
    listing = client.get(
        "/api/v1/deployments"
        "?environment=production&status=configured",
        headers=headers,
    )

    assert listing.status_code == 200

    result = listing.json()

    assert result["total"] == 1
    assert len(result["items"]) == 1

    # Fetch a specific deployment.
    details = client.get(
        f"/api/v1/deployments/{deployment['id']}",
        headers=headers,
    )

    assert details.status_code == 200
    assert details.json()["id"] == deployment["id"]


def test_deployment_name_is_case_insensitively_unique(
    runtime_client,
    allowed_origin,
    monkeypatch,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    mock_mlflow(monkeypatch)

    first = create_deployment(
        client,
        headers,
        name="Titanic-Production",
    )

    assert first.status_code == 201

    duplicate = create_deployment(
        client,
        headers,
        name="titanic-production",
    )

    assert duplicate.status_code == 409


@pytest.mark.parametrize(
    "model_status,tags",
    [
        ("PENDING_REGISTRATION", {}),
        ("FAILED_REGISTRATION", {}),
        ("READY", {
            "modelops.lifecycle_status": "archived",
        }),
    ],
)
def test_deployment_rejects_unavailable_model_versions(
    runtime_client,
    allowed_origin,
    monkeypatch,
    model_status,
    tags,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    mock_mlflow(
        monkeypatch,
        model_status=model_status,
        tags=tags,
    )

    response = create_deployment(
        client,
        headers,
    )

    assert response.status_code == 409


def test_deployment_stop_is_required_before_delete(
    runtime_client,
    allowed_origin,
    monkeypatch,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    mock_mlflow(monkeypatch)

    created = create_deployment(
        client,
        headers,
    )

    assert created.status_code == 201

    deployment_id = created.json()["id"]

    # A configured deployment cannot be deleted directly.
    blocked_delete = client.delete(
        f"/api/v1/deployments/{deployment_id}",
        headers=headers,
    )

    assert blocked_delete.status_code == 409

    # Stop the deployment definition.
    stopped = client.post(
        f"/api/v1/deployments/{deployment_id}/stop",
        headers=headers,
    )

    assert stopped.status_code == 200
    assert stopped.json()["status"] == "stopped"

    # Repeating stop is idempotent.
    repeated_stop = client.post(
        f"/api/v1/deployments/{deployment_id}/stop",
        headers=headers,
    )

    assert repeated_stop.status_code == 200

    # Stopped deployment can now be deleted.
    deleted = client.delete(
        f"/api/v1/deployments/{deployment_id}",
        headers=headers,
    )

    assert deleted.status_code == 200
    assert deleted.json()["success"] is True

    details = client.get(
        f"/api/v1/deployments/{deployment_id}",
        headers=headers,
    )

    assert details.status_code == 404


def test_deployment_pagination_and_filters(
    runtime_client,
    allowed_origin,
    monkeypatch,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    mock_mlflow(monkeypatch)

    first = create_deployment(
        client,
        headers,
        name="development-deployment",
        environment="development",
    )

    second = create_deployment(
        client,
        headers,
        name="staging-deployment",
        environment="staging",
    )

    assert first.status_code == 201
    assert second.status_code == 201

    result = client.get(
        "/api/v1/deployments?environment=staging&offset=0&limit=1",
        headers=headers,
    )

    assert result.status_code == 200
    assert result.json()["total"] == 1
    assert result.json()["limit"] == 1
    assert result.json()["items"][0]["name"] == "staging-deployment"


def test_deployment_validates_input(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    invalid_name = client.post(
        "/api/v1/deployments",
        headers=headers,
        json=create_payload(name="../unsafe-name"),
    )

    assert invalid_name.status_code == 422

    invalid_version = client.post(
        "/api/v1/deployments",
        headers=headers,
        json={
            **create_payload(),
            "model_version": 0,
        },
    )

    assert invalid_version.status_code == 422


def test_deployment_resource_profile_is_validated_and_persisted(
    runtime_client,
    allowed_origin,
    monkeypatch,
):
    client, pairing_code = runtime_client
    headers = authenticate(client, pairing_code, allowed_origin)
    mock_mlflow(monkeypatch)

    created = client.post(
        "/api/v1/deployments",
        headers=headers,
        json=create_payload(resource_profile="small"),
    )
    assert created.status_code == 201
    assert created.json()["resource_profile"] == "small"

    invalid = client.post(
        "/api/v1/deployments",
        headers=headers,
        json=create_payload(name="invalid-profile", resource_profile="unlimited"),
    )
    assert invalid.status_code == 422


def test_deployment_start_health_prediction_and_stop(
    runtime_client,
    allowed_origin,
    monkeypatch,
):
    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    mock_mlflow(monkeypatch)

    created = create_deployment(
        client,
        headers,
        name="titanic-serving",
    )

    assert created.status_code == 201

    deployment_id = created.json()["id"]

    active, activations, prediction_calls = (
        patch_deployment_runtime(monkeypatch)
    )

    # Inference is not available before activation.
    before_start = client.post(
        f"/api/v1/deployments/{deployment_id}/predict",
        headers=headers,
        json={"records": [{"feature": 1}]},
    )

    assert before_start.status_code == 409

    # Start the deployment.
    started = client.post(
        f"/api/v1/deployments/{deployment_id}/start",
        headers=headers,
    )

    assert started.status_code == 200

    deployment = started.json()

    assert deployment["status"] == "running"
    assert deployment["started_at"] is not None
    assert deployment["last_error"] is None

    assert deployment["endpoint_path"] == (
        f"/api/v1/deployments/{deployment_id}/predict"
    )

    assert activations == [
        (deployment_id, "test-model", "1", "standard")
    ]

    # Health should report a loaded deployment.
    health = client.get(
        f"/api/v1/deployments/{deployment_id}/health",
        headers=headers,
    )

    assert health.status_code == 200
    assert health.json()["ready"] is True

    prediction = client.post(
        f"/api/v1/deployments/{deployment_id}/predict",
        headers=headers,
        json={
            "records": [
                {"feature": 1}
            ]
        },
    )

    assert prediction.status_code == 200

    result = prediction.json()

    assert result["deployment_id"] == deployment_id
    assert result["deployment_name"] == "titanic-serving"
    assert result["version"] == "1"
    assert result["rows_predicted"] == 1

    assert prediction_calls == [
        {
            "deployment_id": deployment_id,
            "records": [{"feature": 1}],
        }
    ]

    # Internal monitoring information must not reach the frontend.
    assert "monitoring" not in result

    # Stop unloads the runtime bundle.
    stopped = client.post(
        f"/api/v1/deployments/{deployment_id}/stop",
        headers=headers,
    )

    assert stopped.status_code == 200
    assert stopped.json()["status"] == "stopped"
    assert deployment_id not in active

    health_after_stop = client.get(
        f"/api/v1/deployments/{deployment_id}/health",
        headers=headers,
    )

    assert health_after_stop.status_code == 200
    assert health_after_stop.json()["ready"] is False


def test_failed_deployment_can_be_stopped_and_deleted(
    runtime_client,
    allowed_origin,
    monkeypatch,
):
    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    mock_mlflow(monkeypatch)

    created = create_deployment(
        client,
        headers,
        name="failed-serving",
    )

    assert created.status_code == 201

    deployment_id = created.json()["id"]

    def fail_activation(**kwargs):
        raise InferenceUnavailableError(
            "Model artifacts are unavailable."
        )

    monkeypatch.setattr(
        deployment_runtime,
        "activate",
        fail_activation,
    )

    started = client.post(
        f"/api/v1/deployments/{deployment_id}/start",
        headers=headers,
    )

    assert started.status_code == 503

    details = client.get(
        f"/api/v1/deployments/{deployment_id}",
        headers=headers,
    )

    assert details.status_code == 200
    assert details.json()["status"] == "failed"
    assert details.json()["last_error"] is not None

    stopped = client.post(
        f"/api/v1/deployments/{deployment_id}/stop",
        headers=headers,
    )

    assert stopped.status_code == 200
    assert stopped.json()["status"] == "stopped"

    deleted = client.delete(
        f"/api/v1/deployments/{deployment_id}",
        headers=headers,
    )

    assert deleted.status_code == 200
    assert deleted.json()["success"] is True


def test_concurrent_start_does_not_mark_deployment_failed(
    runtime_client,
    allowed_origin,
    monkeypatch,
):
    client, pairing_code = runtime_client
    headers = authenticate(client, pairing_code, allowed_origin)

    mock_mlflow(monkeypatch)

    created = create_deployment(client, headers)
    assert created.status_code == 201

    deployment_id = created.json()["id"]

    def raise_busy(**kwargs):
        raise DeploymentRuntimeBusyError(
            "This deployment is already being activated."
        )

    monkeypatch.setattr(
        deployment_runtime,
        "activate",
        raise_busy,
    )

    response = client.post(
        f"/api/v1/deployments/{deployment_id}/start",
        headers=headers,
    )

    assert response.status_code == 409

    details = client.get(
        f"/api/v1/deployments/{deployment_id}",
        headers=headers,
    )

    assert details.status_code == 200
    assert details.json()["status"] == "starting"

def test_deployment_observability_metrics_and_logs(
    runtime_client,
    allowed_origin,
    monkeypatch,
):
    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    mock_mlflow(monkeypatch)

    created = create_deployment(
        client,
        headers,
        name="observability-test",
        resource_profile="small",
    )

    assert created.status_code == 201

    deployment_id = created.json()["id"]

    metrics_payload = {
        "deployment_id": deployment_id,
        "available": True,
        "sampled_at": "2026-12-01T12:00:00+00:00",
        "runtime_state": "running",
        "health": "healthy",
        "ready": True,
        "resource_profile": "small",
        "cpu_percent": 24.5,
        "memory_usage_bytes": 64 * 1024 * 1024,
        "memory_limit_bytes": 512 * 1024 * 1024,
        "memory_percent": 12.5,
        "pids_current": 8,
        "pids_limit": 64,
        "network_rx_bytes": 1024,
        "network_tx_bytes": 2048,
        "container_name": (
            "modelops-serving-12345678-1234-5678-1234-567812345678"
            ),
        "container_id": "b" * 64,
        "image": "modelops-serving:0.1.0",

        "container_created_at": "2026-12-01T00:00:00Z",
        "container_started_at": "2026-12-01T00:01:00Z",
        "container_exit_code": 0,

        "cpu_limit_nanos": 500_000_000,
    }

    logs_payload = {
        "deployment_id": deployment_id,
        "available": True,
        "tail": 200,
        "logs": "2026-12-01T12:00:00Z Model loaded successfully.\n",
        "truncated": False,
        "retrieved_at": "2026-12-01T12:00:01+00:00",
    }

    monkeypatch.setattr(
        deployment_runtime,
        "get_metrics",
        lambda requested_id: metrics_payload,
    )

    monkeypatch.setattr(
        deployment_runtime,
        "get_logs",
        lambda requested_id, tail=200: {
            **logs_payload,
            "tail": tail,
        },
    )

    metrics = client.get(
        f"/api/v1/deployments/{deployment_id}/metrics",
        headers=headers,
    )

    assert metrics.status_code == 200

    metrics_result = metrics.json()

    assert metrics_result["deployment_id"] == deployment_id
    assert metrics_result["deployment_status"] == "configured"
    assert metrics_result["cpu_percent"] == 24.5
    assert metrics_result["memory_percent"] == 12.5
    assert metrics_result["pids_current"] == 8
    assert metrics_result["container_name"].startswith(
        "modelops-serving-"
    )

    assert metrics_result["container_id"] == "b" * 64

    assert metrics_result["image"] == (
        "modelops-serving:0.1.0"
    )

    assert metrics_result["container_created_at"] == (
        "2026-12-01T00:00:00Z"
    )

    assert metrics_result["container_started_at"] == (
        "2026-12-01T00:01:00Z"
    )

    assert metrics_result["container_exit_code"] == 0

    assert metrics_result["cpu_limit_nanos"] == 500_000_000

    logs = client.get(
        f"/api/v1/deployments/{deployment_id}/logs?tail=100",
        headers=headers,
    )

    assert logs.status_code == 200

    logs_result = logs.json()

    assert logs_result["deployment_id"] == deployment_id
    assert logs_result["deployment_status"] == "configured"
    assert logs_result["tail"] == 100
    assert "Model loaded successfully." in logs_result["logs"]

    # The API must reject log requests above the configured maximum.
    invalid_tail = client.get(
        f"/api/v1/deployments/{deployment_id}/logs?tail=501",
        headers=headers,
    )

    assert invalid_tail.status_code == 422


def test_deployment_restart_preserves_resource_profile(
    runtime_client,
    allowed_origin,
    monkeypatch,
):
    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    mock_mlflow(monkeypatch)

    created = create_deployment(
        client,
        headers,
        name="restart-large-deployment",
        resource_profile="large",
    )

    assert created.status_code == 201

    deployment_id = created.json()["id"]

    active, activations, _ = patch_deployment_runtime(monkeypatch)

    started = client.post(
        f"/api/v1/deployments/{deployment_id}/start",
        headers=headers,
    )

    assert started.status_code == 200
    assert deployment_id in active

    restarted = client.post(
        f"/api/v1/deployments/{deployment_id}/restart",
        headers=headers,
    )

    assert restarted.status_code == 200
    assert restarted.json()["status"] == "running"
    assert restarted.json()["resource_profile"] == "large"

    assert activations == [
        (deployment_id, "test-model", "1", "large"),
        (deployment_id, "test-model", "1", "large"),
    ]