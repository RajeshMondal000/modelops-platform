import pytest

from types import SimpleNamespace

from app.services.inference_service import (
    resolve_model_version,
    InferenceConflictError,
)


def authenticate(client, pairing_code, origin):

    response = client.post(
        "/api/v1/auth/pair",
        json={"pairing_code": pairing_code},
        headers={"Origin": origin},
    )

    assert response.status_code == 200

    return {
        "Authorization": (
            f"Bearer {response.json()['access_token']}"
        )
    }


def test_registry_archive_requires_authentication(runtime_client):

    client, _ = runtime_client

    response = client.post(
        "/api/v1/registry/models/test-model/versions/1/archive"
    )

    assert response.status_code == 401


def test_registry_archive_route(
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

    expected = {
        "name": "test-model",
        "version": "1",
        "tags": {
            "modelops.lifecycle_status": "archived",
        },
    }

    monkeypatch.setattr(
        "app.api.routes.registry.archive_registered_model_version",
        lambda **kwargs: expected,
    )

    response = client.post(
        "/api/v1/registry/models/test-model/versions/1/archive",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json() == expected


def test_registry_restore_route(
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

    expected = {
        "name": "test-model",
        "version": "1",
        "tags": {
            "modelops.lifecycle_status": "active",
        },
    }

    monkeypatch.setattr(
        "app.api.routes.registry.restore_registered_model_version",
        lambda **kwargs: expected,
    )

    response = client.post(
        "/api/v1/registry/models/test-model/versions/1/restore",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json() == expected


def test_monitoring_report_delete_route(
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

    expected = {
        "success": True,
        "report_id": "report-123",
        "message": "Monitoring report deleted.",
    }

    monkeypatch.setattr(
        "app.api.routes.monitoring.delete_monitoring_report",
        lambda **kwargs: expected,
    )

    response = client.delete(
        "/api/v1/monitoring/reports/report-123",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json() == expected


def test_telemetry_summary_route(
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

    expected = {
        "model_name": "test-model",
        "model_version": "1",
        "batch_count": 3,
        "record_count": 120,
        "oldest_created_at": None,
        "newest_created_at": None,
        "retention_days": 30,
    }

    monkeypatch.setattr(
        "app.api.routes.inference.get_inference_telemetry_summary",
        lambda **kwargs: expected,
    )

    response = client.get(
        "/api/v1/inference/models/test-model/versions/1/telemetry",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json() == expected


def test_archived_model_version_cannot_be_resolved(
    monkeypatch,
):

    archived_version = SimpleNamespace(
        status="READY",
        version="1",
        tags={
            "modelops.lifecycle_status": "archived",
        },
    )

    class FakeClient:

        def get_model_version(self, **kwargs):
            return archived_version

    monkeypatch.setattr(
        "app.services.inference_service.get_mlflow_client",
        lambda: FakeClient(),
    )

    with pytest.raises(
        InferenceConflictError,
        match="archived",
    ):

        resolve_model_version(
            model_name="test-model",
            version=1,
            alias=None,
        )