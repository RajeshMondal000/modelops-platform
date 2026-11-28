
def pair_runtime(client, pairing_code, origin):
    return client.post(
        "/api/v1/auth/pair",
        json={"pairing_code": pairing_code},
        headers={"Origin": origin},
    )


def test_health_endpoint_is_public(runtime_client):
    client, _ = runtime_client

    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json()["status"] == "healthy"


def test_runtime_info_requires_authentication(runtime_client):
    client, _ = runtime_client

    response = client.get("/api/v1/runtime/info")

    assert response.status_code == 401


def test_pairing_requires_allowed_origin(
    runtime_client,
    allowed_origin,
):
    client, pairing_code = runtime_client

    # Missing Origin must be rejected.
    response = client.post(
        "/api/v1/auth/pair",
        json={"pairing_code": pairing_code},
    )

    assert response.status_code == 403

    # An unauthorized Origin must also be rejected.
    response = pair_runtime(
        client,
        pairing_code,
        "https://unauthorized.example",
    )

    assert response.status_code == 403


def test_invalid_pairing_code_is_rejected(
    runtime_client,
    allowed_origin,
):
    client, pairing_code = runtime_client

    response = pair_runtime(
        client,
        "00000-00000",
        allowed_origin,
    )

    assert response.status_code == 401

    # An incorrect attempt must not consume the real code.
    response = pair_runtime(
        client,
        pairing_code,
        allowed_origin,
    )

    assert response.status_code == 200


def test_complete_authentication_lifecycle(
    runtime_client,
    allowed_origin,
):
    client, pairing_code = runtime_client

    # Pair the frontend with the runtime.
    pair_response = pair_runtime(
        client,
        pairing_code,
        allowed_origin,
    )

    assert pair_response.status_code == 200

    pair_data = pair_response.json()

    assert pair_data["token_type"] == "bearer"
    assert pair_data["access_token"]
    assert pair_data["runtime_id"]

    token = pair_data["access_token"]

    headers = {
        "Authorization": f"Bearer {token}"
    }

    # Verify the session.
    session_response = client.get(
        "/api/v1/auth/session",
        headers=headers,
    )

    assert session_response.status_code == 200
    assert session_response.json()["authenticated"] is True

    # Access protected runtime information.
    info_response = client.get(
        "/api/v1/runtime/info",
        headers=headers,
    )

    assert info_response.status_code == 200

    runtime_data = info_response.json()

    assert runtime_data["runtime_id"] == pair_data["runtime_id"]
    assert runtime_data["service"] == "modelops-runtime"
    assert runtime_data["status"] == "ready"

    # Disconnect and revoke the session.
    disconnect_response = client.post(
        "/api/v1/auth/disconnect",
        headers=headers,
    )

    assert disconnect_response.status_code == 200
    assert disconnect_response.json()["success"] is True

    # The revoked token must no longer work.
    session_response = client.get(
        "/api/v1/auth/session",
        headers=headers,
    )

    assert session_response.status_code == 401

    info_response = client.get(
        "/api/v1/runtime/info",
        headers=headers,
    )

    assert info_response.status_code == 401


def test_pairing_code_cannot_be_reused(
    runtime_client,
    allowed_origin,
):
    client, pairing_code = runtime_client

    first_response = pair_runtime(
        client,
        pairing_code,
        allowed_origin,
    )

    assert first_response.status_code == 200

    second_response = pair_runtime(
        client,
        pairing_code,
        allowed_origin,
    )

    assert second_response.status_code == 410


def test_invalid_bearer_token_is_rejected(runtime_client):
    client, _ = runtime_client

    response = client.get(
        "/api/v1/runtime/info",
        headers={
            "Authorization": "Bearer invalid-token"
        },
    )

    assert response.status_code == 401
