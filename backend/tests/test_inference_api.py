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


def test_inference_requires_authentication(runtime_client):

    client, _ = runtime_client

    response = client.post(
        "/api/v1/inference/models/titanic-survival/predict",
        json={
            "records": [
                {"feature": 1}
            ]
        },
    )

    assert response.status_code == 401


def test_inference_returns_predictions(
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

    expected_result = {
        "model_name": "titanic-survival",
        "version": "1",
        "alias": "champion",
        "task_type": "classification",
        "target_column": "Survived",
        "rows_predicted": 2,
        "predictions": [
            {
                "prediction": 0,
                "probabilities": {
                    "0": 0.8,
                    "1": 0.2,
                },
            },
            {
                "prediction": 1,
                "probabilities": {
                    "0": 0.1,
                    "1": 0.9,
                },
            },
        ],
    }

    monkeypatch.setattr(
        "app.api.routes.inference.predict_records",
        lambda **kwargs: expected_result,
    )

    response = client.post(
        "/api/v1/inference/models/titanic-survival/predict",
        headers=headers,
        json={
            "records": [
                {"feature": 10},
                {"feature": 20},
            ]
        },
    )

    assert response.status_code == 200
    assert response.json() == expected_result


def test_inference_rejects_missing_records(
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
        "/api/v1/inference/models/titanic-survival/predict",
        headers=headers,
        json={
            "records": []
        },
    )

    assert response.status_code == 422


def test_inference_rejects_version_and_alias_together(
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
        "/api/v1/inference/models/titanic-survival/predict",
        headers=headers,
        json={
            "records": [
                {"feature": 10}
            ],
            "version": 1,
            "alias": "champion",
        },
    )

    assert response.status_code == 422