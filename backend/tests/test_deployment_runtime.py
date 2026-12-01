
import pytest
from typing import cast

from app.services.controller_client import (
    ServingControllerClient,
    ServingControllerUnavailableError,
)
from app.services.deployment_runtime import (
    DeploymentRuntimeManager,
)
from app.services.inference_service import (
    InferenceConflictError,
    InferenceUnavailableError,
)


DEPLOYMENT_ID = "12345678-1234-5678-1234-567812345678"


class FakeController:
    def __init__(self):
        self.deployments = {}
        self.created_profiles = []
        self.calls = []

    def create_deployment(
        self,
        deployment_id,
        model_name,
        model_version,
        resource_profile="standard",
    ):
        self.calls.append("create")

        self.created_profiles.append(resource_profile)

        self.deployments[deployment_id] = {
            "deployment_id": deployment_id,
            "model_name": model_name,
            "model_version": str(model_version),
            "resource_profile": resource_profile,
            "state": "created",
        }

    def start_deployment(self, deployment_id):
        self.calls.append("start")
        self.deployments[deployment_id]["state"] = "running"

    def get_deployment(self, deployment_id):
        if deployment_id not in self.deployments:
            from app.services.controller_client import (
                ServingControllerNotFoundError,
            )
            raise ServingControllerNotFoundError("Not found.")

        return dict(self.deployments[deployment_id])

    def stop_deployment(self, deployment_id):
        self.calls.append("stop")
        self.deployments[deployment_id]["state"] = "exited"

    def delete_deployment(self, deployment_id):
        self.calls.append("delete")
        self.deployments.pop(deployment_id, None)

    def get_deployment_metrics(self, deployment_id):
        return {
            "deployment_id": deployment_id,
            "available": True,
            "cpu_percent": 25.0,
        }

    def get_deployment_logs(self, deployment_id, tail=200):
        return {
            "deployment_id": deployment_id,
            "available": True,
            "tail": tail,
            "logs": "Model loaded successfully.",
            "truncated": False,
        }


class FakeReadyResponse:
    status_code = 200

    def __init__(self, model_name="demo-model", model_version="1"):
        self.payload = {
            "status": "ready",
            "model_name": model_name,
            "model_version": model_version,
        }

    def json(self):
        return self.payload


def test_runtime_complete_lifecycle(monkeypatch):
    controller = FakeController()
    runtime = DeploymentRuntimeManager(
        controller=cast(ServingControllerClient, controller),
    )

    monkeypatch.setattr(
        "app.services.deployment_runtime.httpx.get",
        lambda *args, **kwargs: FakeReadyResponse(),
    )

    activated = runtime.activate(
        deployment_id=DEPLOYMENT_ID,
        model_name="demo-model",
        model_version="1",
        resource_profile="large",
    )

    assert activated["state"] == "running"
    assert controller.created_profiles == ["large"]
    assert controller.calls == ["create", "start"]

    metrics = runtime.get_metrics(DEPLOYMENT_ID)

    assert metrics["cpu_percent"] == 25.0

    logs = runtime.get_logs(
        DEPLOYMENT_ID,
        tail=100,
    )

    assert logs["tail"] == 100
    assert "Model loaded successfully" in logs["logs"]

    # Stop the running container.
    assert runtime.deactivate(DEPLOYMENT_ID) is True

    assert (
        controller.deployments[DEPLOYMENT_ID]["state"]
        == "exited"
    )

    # Delete the stopped container.
    assert runtime.remove(DEPLOYMENT_ID) is True

    assert DEPLOYMENT_ID not in controller.deployments
    assert controller.calls == [
        "create",
        "start",
        "stop",
        "delete",
    ]


def test_runtime_rejects_wrong_model_readiness(monkeypatch):
    controller = FakeController()
    runtime = DeploymentRuntimeManager(
        controller=cast(ServingControllerClient, controller),
    )

    monkeypatch.setattr(
        "app.services.deployment_runtime.httpx.get",
        lambda *args, **kwargs: FakeReadyResponse(
            model_name="different-model",
            model_version="1",
        ),
    )

    with pytest.raises(InferenceConflictError):
        runtime.activate(
            deployment_id=DEPLOYMENT_ID,
            model_name="demo-model",
            model_version="1",
            resource_profile="small",
        )

    # Failed activation must release the in-progress lock.
    assert DEPLOYMENT_ID not in runtime._starting


def test_runtime_maps_controller_unavailability():
    class UnavailableController(FakeController):
        def create_deployment(self, *args, **kwargs):
            raise ServingControllerUnavailableError(
                "Controller is unavailable."
            )

    runtime = DeploymentRuntimeManager(
        controller=cast(ServingControllerClient, UnavailableController()),
    )

    with pytest.raises(InferenceUnavailableError):
        runtime.activate(
            deployment_id=DEPLOYMENT_ID,
            model_name="demo-model",
            model_version="1",
        )

    assert DEPLOYMENT_ID not in runtime._starting
