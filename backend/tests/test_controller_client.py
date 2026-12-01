
import pytest

from app.services.controller_client import (
    ServingControllerClient,
    ServingControllerNotFoundError,
    ServingControllerUnavailableError,
)


DEPLOYMENT_ID = "12345678-1234-5678-1234-567812345678"


class FakeResponse:
    def __init__(self, status_code, payload):
        self.status_code = status_code
        self.payload = payload
        self.content = b"present" if payload is not None else b""
        self.is_success = 200 <= status_code < 300

    def json(self):
        return self.payload


class FakeHttpxClient:
    calls = []
    next_response: FakeResponse | None = None

    def __init__(self, **kwargs):
        self.options = kwargs

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def request(self, **kwargs):
        self.calls.append(kwargs)

        if self.next_response is not None:
            return self.next_response

        return FakeResponse(
            200,
            {
                "deployment_id": DEPLOYMENT_ID,
                "available": True,
                "logs": "Model loaded successfully.",
                "tail": 100,
            },
        )


def test_controller_client_metrics_and_logs(monkeypatch):
    FakeHttpxClient.calls.clear()
    FakeHttpxClient.next_response = None

    monkeypatch.setattr(
        "app.services.controller_client.httpx.Client",
        FakeHttpxClient,
    )

    client = ServingControllerClient(
        base_url="http://serving-controller:8100",
        token="test-controller-token",
    )

    metrics = client.get_deployment_metrics(DEPLOYMENT_ID)

    assert metrics["available"] is True

    logs = client.get_deployment_logs(
        DEPLOYMENT_ID,
        tail=100,
    )

    assert logs["tail"] == 100

    metrics_call, logs_call = FakeHttpxClient.calls

    assert metrics_call["method"] == "GET"
    assert metrics_call["url"] == (
        f"/v1/deployments/{DEPLOYMENT_ID}/metrics"
    )

    assert logs_call["method"] == "GET"
    assert logs_call["url"] == (
        f"/v1/deployments/{DEPLOYMENT_ID}/logs"
    )
    assert logs_call["params"] == {"tail": 100}

    for call in FakeHttpxClient.calls:
        assert call["headers"]["X-ModelOps-Controller-Token"] == (
            "test-controller-token"
        )


def test_controller_client_rejects_missing_credentials():
    client = ServingControllerClient(
        base_url="http://serving-controller:8100",
        token="",
    )

    with pytest.raises(ServingControllerUnavailableError):
        client.get_deployment_metrics(DEPLOYMENT_ID)


def test_controller_client_maps_not_found(monkeypatch):
    FakeHttpxClient.next_response = FakeResponse(
        404,
        {"detail": "Managed serving container not found."},
    )

    monkeypatch.setattr(
        "app.services.controller_client.httpx.Client",
        FakeHttpxClient,
    )

    client = ServingControllerClient(
        base_url="http://serving-controller:8100",
        token="test-token",
    )

    with pytest.raises(ServingControllerNotFoundError):
        client.get_deployment_metrics(DEPLOYMENT_ID)

    FakeHttpxClient.next_response = None


def test_controller_client_rejects_excessive_log_tail():
    client = ServingControllerClient(
        base_url="http://serving-controller:8100",
        token="test-token",
    )

    with pytest.raises(ValueError):
        client.get_deployment_logs(
            DEPLOYMENT_ID,
            tail=501,
        )
