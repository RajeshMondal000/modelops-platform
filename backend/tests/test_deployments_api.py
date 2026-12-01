from types import SimpleNamespace

import pytest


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
):

    return {
        "name": name,
        "model_name": "test-model",
        "model_version": 1,
        "environment": environment,
        "description": "Deployment lifecycle test",
    }


def create_deployment(
    client,
    headers,
    name="test-deployment",
    environment="development",
):

    return client.post(
        "/api/v1/deployments",
        headers=headers,
        json=create_payload(
            name=name,
            environment=environment,
        ),
    )


def test_deployments_require_authentication(runtime_client):

    client, _ = runtime_client

    response = client.get(
        "/api/v1/deployments"
    )

    assert response.status_code == 401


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