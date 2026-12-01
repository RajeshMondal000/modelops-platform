
from uuid import uuid4

from app import main as main_module
from app.models.deployment import Deployment
from app.services.deployment_runtime import deployment_runtime
from app.services.deployment_service import recover_deployment_runtimes


def test_recovery_preserves_profiles_and_survives_cleanup_failure(
    runtime_client,
    monkeypatch,
):
    running_id = str(uuid4())
    starting_id = str(uuid4())
    stopping_id = str(uuid4())

    rows = [
        Deployment(
            id=running_id,
            name="recover-large",
            name_key="recover-large",
            model_name="test-model",
            model_version="1",
            model_uri="models:/test-model/1",
            environment="development",
            resource_profile="large",
            status="running",
        ),
        Deployment(
            id=starting_id,
            name="recover-failed",
            name_key="recover-failed",
            model_name="test-model",
            model_version="1",
            model_uri="models:/test-model/1",
            environment="development",
            resource_profile="small",
            status="starting",
        ),
        Deployment(
            id=stopping_id,
            name="recover-stopping",
            name_key="recover-stopping",
            model_name="test-model",
            model_version="1",
            model_uri="models:/test-model/1",
            environment="development",
            resource_profile="standard",
            status="stopping",
        ),
    ]

    # runtime_client replaces this SessionLocal with its isolated DB.
    with main_module.SessionLocal() as db:
        db.add_all(rows)
        db.commit()

        activation_calls = []

        def fake_activate(
            deployment_id,
            model_name,
            model_version,
            resource_profile="standard",
        ):
            activation_calls.append(
                (deployment_id, resource_profile)
            )

            if deployment_id == starting_id:
                raise RuntimeError("Simulated model recovery failure.")

            return {"state": "running"}

        def fake_deactivate(deployment_id):
            if deployment_id == starting_id:
                raise RuntimeError("Simulated controller outage.")

            return True

        monkeypatch.setattr(
            deployment_runtime,
            "activate",
            fake_activate,
        )

        monkeypatch.setattr(
            deployment_runtime,
            "deactivate",
            fake_deactivate,
        )

        result = recover_deployment_runtimes(db)

        assert result == {
            "recovered": 1,
            "failed": 1,
            "stopped": 1,
        }

        assert (running_id, "large") in activation_calls
        assert (starting_id, "small") in activation_calls

        db.expire_all()

        running = db.get(Deployment, running_id)
        starting = db.get(Deployment, starting_id)
        stopping = db.get(Deployment, stopping_id)

        assert running is not None
        assert starting is not None
        assert stopping is not None

        assert running.status == "running"
        assert starting.status == "failed"
        assert stopping.status == "stopped"
        assert starting.last_error is not None
