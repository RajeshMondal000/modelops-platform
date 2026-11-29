def authenticate(client, pairing_code, allowed_origin):

    response = client.post(
        "/api/v1/auth/pair",
        json={"pairing_code": pairing_code},
        headers={"Origin": allowed_origin},
    )

    assert response.status_code == 200

    return {
        "Authorization": (
            f"Bearer {response.json()['access_token']}"
        )
    }


def test_registry_requires_authentication(runtime_client):

    client, _ = runtime_client

    response = client.get(
        "/api/v1/registry/models"
    )

    assert response.status_code == 401


def test_registry_lists_models(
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

    expected_models = [
        {
            "name": "titanic-survival",
            "description": "Titanic classification model",
            "tags": {},
            "aliases": {"champion": "1"},
            "versions": [],
        }
    ]

    monkeypatch.setattr(
        "app.api.routes.registry.list_registered_models",
        lambda: expected_models,
    )

    response = client.get(
        "/api/v1/registry/models",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["items"] == expected_models


def test_registration_rejects_missing_training_run(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    response = client.post(
        "/api/v1/registry/register",
        headers=headers,
        json={
            "training_run_id": "00000000-0000-0000-0000-000000000000",
            "name": "test-model",
        },
    )

    assert response.status_code == 404
    assert response.json()["detail"] == "Training run not found."


def test_registry_rejects_invalid_alias(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    response = client.post(
        "/api/v1/registry/models/test-model/aliases",
        headers=headers,
        json={
            "version": 1,
            "alias": "v1",
        },
    )

    assert response.status_code == 422