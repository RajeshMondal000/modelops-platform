import pandas as pd

from app.models.inference_batch import InferenceBatch
from app.services.monitoring_service import persist_prediction_batch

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


def test_inference_persists_transformed_features(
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

    captured = {}

    def fake_predict(**kwargs):

        # The inference route must provide its database session.
        db = kwargs["db"]

        transformed_features = pd.DataFrame({
            "numeric_feature": [0.25, 0.75],
            "categorical_A": [1.0, 0.0],
        })

        persist_prediction_batch(
            db=db,
            model_name="titanic-survival",
            model_version="1",
            alias="champion",
            task_type="classification",
            target_column="Survived",
            transformed_features=transformed_features,
            prediction_results=expected_result["predictions"],
            latency_ms=12.5,
        )

        stored = db.query(InferenceBatch).one()

        captured["log"] = {
            "model_name": stored.model_name,
            "model_version": stored.model_version,
            "alias": stored.alias,
            "row_count": stored.row_count,
            "feature_columns": stored.feature_columns,
            "feature_rows": stored.feature_rows,
            "latency_ms": stored.latency_ms,
        }

        return expected_result

    monkeypatch.setattr(
        "app.api.routes.inference.predict_records",
        fake_predict,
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

    # Monitoring must not alter the prediction API response.
    assert response.json() == expected_result

    # Verify the transformed data was persisted.
    assert captured["log"]["model_name"] == "titanic-survival"
    assert captured["log"]["model_version"] == "1"
    assert captured["log"]["alias"] == "champion"

    assert captured["log"]["row_count"] == 2

    assert captured["log"]["feature_columns"] == [
        "numeric_feature",
        "categorical_A",
    ]

    assert captured["log"]["feature_rows"] == [
        [0.25, 1.0],
        [0.75, 0.0],
    ]

    assert captured["log"]["latency_ms"] == 12.5