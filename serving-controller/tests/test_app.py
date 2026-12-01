from fastapi.testclient import TestClient

from app.main import create_app


TOKEN = "test-controller-token"
DEPLOYMENT_ID = "12345678-1234-5678-1234-567812345678"


class FakeEngine:
    connected = True

    def __init__(self):
        self.rows = {}

    async def connect(self):
        self.connected = True

    async def close(self):
        self.connected = False

    async def inspect_container(self, name):
        if name not in self.rows:
            from app.docker_engine import DockerEngineError
            raise DockerEngineError(404, "not found")
        return self.rows[name]

    async def create_container(self, name, config):
        labels = config["Labels"]
        self.rows[name] = {
            "Id": "a" * 64,
            "Created": "2026-12-01T00:00:00Z",
            "Config": {
                "Image": config["Image"],
                "Labels": labels,
            },
            "State": {
                "Status": "created",
                "Running": False,
                "ExitCode": 0,
            },
        }
        return "a" * 64

    async def list_containers(self):
        return [
            {
                "Labels": row["Config"]["Labels"],
            }
            for row in self.rows.values()
        ]

    async def start_container(self, name):
        self.rows[name]["State"].update({
            "Status": "running",
            "Running": True,
            "Health": {"Status": "healthy"},
            "StartedAt": "2026-12-01T00:01:00Z",
        })

    async def stop_container(self, name, timeout):
        self.rows[name]["State"].update({
            "Status": "exited",
            "Running": False,
            "Health": {"Status": "unhealthy"},
        })

    async def restart_container(self, name, timeout):
        await self.start_container(name)

    async def remove_container(self, name):
        self.rows.pop(name, None)


def headers():
    return {"X-ModelOps-Controller-Token": TOKEN}


def test_controller_requires_token():
    app = create_app(engine_client=FakeEngine(), controller_token=TOKEN)
    with TestClient(app) as client:
        response = client.get(f"/v1/deployments/{DEPLOYMENT_ID}")
    assert response.status_code == 401


def test_create_start_stop_and_delete_lifecycle():
    engine = FakeEngine()
    app = create_app(engine_client=engine, controller_token=TOKEN)

    with TestClient(app) as client:
        created = client.post(
            "/v1/deployments",
            headers=headers(),
            json={
                "deployment_id": DEPLOYMENT_ID,
                "model_name": "demo-model",
                "model_version": 1,
            },
        )
        assert created.status_code == 201
        assert created.json()["state"] == "created"
        assert created.json()["ready"] is False

        started = client.post(
            f"/v1/deployments/{DEPLOYMENT_ID}/start",
            headers=headers(),
        )
        assert started.status_code == 200
        assert started.json()["state"] == "running"
        assert started.json()["ready"] is True

        stopped = client.post(
            f"/v1/deployments/{DEPLOYMENT_ID}/stop",
            headers=headers(),
        )
        assert stopped.status_code == 200
        assert stopped.json()["state"] == "exited"

        deleted = client.delete(
            f"/v1/deployments/{DEPLOYMENT_ID}",
            headers=headers(),
        )
        assert deleted.status_code == 200


def test_create_is_idempotent_for_same_model_version():
    engine = FakeEngine()
    app = create_app(engine_client=engine, controller_token=TOKEN)
    payload = {
        "deployment_id": DEPLOYMENT_ID,
        "model_name": "demo-model",
        "model_version": 1,
    }

    with TestClient(app) as client:
        first = client.post("/v1/deployments", headers=headers(), json=payload)
        second = client.post("/v1/deployments", headers=headers(), json=payload)

    assert first.status_code == 201
    assert second.status_code == 201
    assert first.json()["container_id"] == second.json()["container_id"]


def test_create_rejects_invalid_model_name():
    app = create_app(engine_client=FakeEngine(), controller_token=TOKEN)
    with TestClient(app) as client:
        response = client.post(
            "/v1/deployments",
            headers=headers(),
            json={
                "deployment_id": DEPLOYMENT_ID,
                "model_name": "../not-allowed",
                "model_version": 1,
            },
        )
    assert response.status_code == 422
