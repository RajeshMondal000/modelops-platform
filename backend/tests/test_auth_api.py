from app.auth.dependencies import auth_manager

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
        json={
            "refresh_token": pair_data["refresh_token"],
        },
        headers=headers | {
            "Origin": allowed_origin,
        },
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

def test_refresh_token_survives_runtime_restart(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    pair_response = pair_runtime(
        client,
        pairing_code,
        allowed_origin,
    )

    assert pair_response.status_code == 200

    pair_data = pair_response.json()

    old_runtime_id = pair_data["runtime_id"]
    old_access_token = pair_data["access_token"]
    refresh_token = pair_data["refresh_token"]

    # Simulate a FastAPI process restart.
    # Existing access sessions are cleared, but DB credentials survive.
    auth_manager.start()

    old_access_response = client.get(
        "/api/v1/runtime/info",
        headers={
            "Authorization": f"Bearer {old_access_token}",
        },
    )

    assert old_access_response.status_code == 401

    refresh_response = client.post(
        "/api/v1/auth/refresh",
        json={
            "refresh_token": refresh_token,
        },
        headers={
            "Origin": allowed_origin,
        },
    )

    assert refresh_response.status_code == 200

    refresh_data = refresh_response.json()

    assert refresh_data["access_token"]
    assert refresh_data["refresh_token"]
    assert refresh_data["runtime_id"] != old_runtime_id

    # The refreshed access token must authenticate against
    # the new runtime process.
    info_response = client.get(
        "/api/v1/runtime/info",
        headers={
            "Authorization": (
                f"Bearer {refresh_data['access_token']}"
            ),
        },
    )

    assert info_response.status_code == 200


def test_refresh_token_rotation_and_replay_revocation(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    pair_response = pair_runtime(
        client,
        pairing_code,
        allowed_origin,
    )

    pair_data = pair_response.json()

    original_refresh_token = pair_data["refresh_token"]

    first_refresh = client.post(
        "/api/v1/auth/refresh",
        json={
            "refresh_token": original_refresh_token,
        },
        headers={
            "Origin": allowed_origin,
        },
    )

    assert first_refresh.status_code == 200

    first_data = first_refresh.json()

    rotated_token = first_data["refresh_token"]

    assert rotated_token != original_refresh_token

    # Replaying an already-consumed credential must revoke
    # the associated remembered device.
    replay_response = client.post(
        "/api/v1/auth/refresh",
        json={
            "refresh_token": original_refresh_token,
        },
        headers={
            "Origin": allowed_origin,
        },
    )

    assert replay_response.status_code == 401
    assert "reuse detected" in replay_response.json()["detail"]

    # The newly issued credential must now also be rejected.
    next_refresh = client.post(
        "/api/v1/auth/refresh",
        json={
            "refresh_token": rotated_token,
        },
        headers={
            "Origin": allowed_origin,
        },
    )

    assert next_refresh.status_code == 401


def test_disconnect_revokes_remembered_device(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    pair_response = pair_runtime(
        client,
        pairing_code,
        allowed_origin,
    )

    pair_data = pair_response.json()

    token = pair_data["access_token"]
    refresh_token = pair_data["refresh_token"]

    disconnect_response = client.post(
        "/api/v1/auth/disconnect",
        json={
            "refresh_token": refresh_token,
        },
        headers={
            "Authorization": f"Bearer {token}",
            "Origin": allowed_origin,
        },
    )

    assert disconnect_response.status_code == 200

    result = disconnect_response.json()

    assert result["success"] is True
    assert result["device_revoked"] is True

    refresh_response = client.post(
        "/api/v1/auth/refresh",
        json={
            "refresh_token": refresh_token,
        },
        headers={
            "Origin": allowed_origin,
        },
    )

    assert refresh_response.status_code == 401
