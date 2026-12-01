import numpy as np
import pandas as pd
import pytest

from fastapi.testclient import TestClient

from app.main import (
    LoadedModelBundle,
    PredictionInputError,
    PredictionRequest,
    create_app,
    predict_with_bundle,
)


# ============================================================
# TEST MODEL AND PREPROCESSOR
# ============================================================

class FakePreprocessor:

    def transform(self, features):

        age = pd.to_numeric(
            features["Age"],
            errors="coerce",
        ).fillna(0).to_numpy()

        embarked_s = (
            features["Embarked"] == "S"
        ).astype(float).to_numpy()

        return np.column_stack([
            age,
            embarked_s,
        ])

    def get_feature_names_out(self):

        return np.array([
            "numeric__Age",
            "categorical__Embarked_S",
        ])


class FakeModel:

    classes_ = np.array([0, 1])

    def predict(self, features):

        return (
            features["numeric__Age"].to_numpy() >= 18
        ).astype(int)

    def predict_proba(self, features):

        predictions = self.predict(features)

        return np.array([
            (
                [0.8, 0.2]
                if prediction == 0
                else [0.1, 0.9]
            )
            for prediction in predictions
        ])


def make_bundle():

    artifact = {
        "preprocessor": FakePreprocessor(),

        "input_feature_columns": [
            "Age",
            "Embarked",
        ],

        "numeric_columns": [
            "Age",
        ],

        "categorical_columns": [
            "Embarked",
        ],

        "feature_columns": [
            "numeric__Age",
            "categorical__Embarked_S",
        ],
    }

    return LoadedModelBundle(
        model_name="test-model",
        model_version="1",
        model=FakeModel(),
        artifact=artifact,
        task_type="classification",
        target_column="Survived",
    )


# ============================================================
# INFERENCE TESTS
# ============================================================

def test_predict_with_bundle():

    bundle = make_bundle()

    result = predict_with_bundle(
        bundle=bundle,
        records=[
            {
                "Age": "22",
                "Embarked": "S",
            },
            {
                "Age": "15",
                "Embarked": "C",
            },
        ],
    )

    assert result["model_name"] == "test-model"
    assert result["version"] == "1"
    assert result["task_type"] == "classification"
    assert result["target_column"] == "Survived"

    assert result["rows_predicted"] == 2

    assert result["predictions"][0]["prediction"] == 1
    assert result["predictions"][1]["prediction"] == 0

    assert result["predictions"][0]["probabilities"] == {
        "0": 0.1,
        "1": 0.9,
    }


def test_prediction_rejects_missing_features():

    bundle = make_bundle()

    with pytest.raises(
        PredictionInputError,
        match="missing required features",
    ):

        predict_with_bundle(
            bundle=bundle,
            records=[
                {
                    "Age": 22,
                }
            ],
        )


def test_prediction_request_rejects_empty_record():

    with pytest.raises(ValueError):

        PredictionRequest.model_validate({
            "records": [
                {}
            ]
        })


def test_prediction_request_rejects_nested_values():

    with pytest.raises(ValueError):

        PredictionRequest.model_validate({
            "records": [
                {
                    "Age": {
                        "value": 22,
                    }
                }
            ]
        })


# ============================================================
# API TESTS
# ============================================================

def set_test_environment(monkeypatch):

    monkeypatch.setenv(
        "MODEL_NAME",
        "test-model",
    )

    monkeypatch.setenv(
        "MODEL_VERSION",
        "1",
    )

    monkeypatch.setenv(
        "MLFLOW_TRACKING_URI",
        "http://localhost:5000",
    )


def test_health_endpoints(
    monkeypatch,
):

    set_test_environment(monkeypatch)

    bundle = make_bundle()

    client_app = create_app(
        bundle_loader=lambda settings: bundle,
    )

    with TestClient(client_app) as client:

        live = client.get("/health/live")

        assert live.status_code == 200
        assert live.json()["status"] == "alive"

        ready = client.get("/health/ready")

        assert ready.status_code == 200

        assert ready.json() == {
            "status": "ready",
            "service": "modelops-model-serving",
            "model_name": "test-model",
            "model_version": "1",
        }


def test_prediction_api(
    monkeypatch,
):

    set_test_environment(monkeypatch)

    bundle = make_bundle()

    client_app = create_app(
        bundle_loader=lambda settings: bundle,
    )

    with TestClient(client_app) as client:

        response = client.post(
            "/predict",
            json={
                "records": [
                    {
                        "Age": 22,
                        "Embarked": "S",
                    }
                ]
            },
        )

        assert response.status_code == 200

        result = response.json()

        assert result["model_name"] == "test-model"
        assert result["version"] == "1"
        assert result["rows_predicted"] == 1

        assert result["predictions"][0]["prediction"] == 1


def test_prediction_api_rejects_missing_features(
    monkeypatch,
):

    set_test_environment(monkeypatch)

    bundle = make_bundle()

    client_app = create_app(
        bundle_loader=lambda settings: bundle,
    )

    with TestClient(client_app) as client:

        response = client.post(
            "/predict",
            json={
                "records": [
                    {
                        "Age": 22,
                    }
                ]
            },
        )

        assert response.status_code == 422
        assert "missing required features" in response.json()["detail"]


def test_prediction_api_rejects_invalid_payload(
    monkeypatch,
):

    set_test_environment(monkeypatch)

    bundle = make_bundle()

    client_app = create_app(
        bundle_loader=lambda settings: bundle,
    )

    with TestClient(client_app) as client:

        response = client.post(
            "/predict",
            json={
                "records": []
            },
        )

        assert response.status_code == 422