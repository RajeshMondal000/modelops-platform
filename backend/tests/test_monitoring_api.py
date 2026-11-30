from app.services.drift_service import extract_drift_summary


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


def test_monitoring_requires_authentication(runtime_client):

    client, _ = runtime_client

    response = client.get(
        "/api/v1/monitoring/models/titanic-survival/versions/1/reports"
    )

    assert response.status_code == 401


def test_monitoring_report_history_is_empty_initially(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    response = client.get(
        "/api/v1/monitoring/models/titanic-survival/versions/1/reports",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json()["items"] == []
    assert response.json()["total"] == 0


def test_monitoring_creates_reference_baseline(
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

    expected = {
        "created": True,
        "model_name": "titanic-survival",
        "version": "1",
        "reference_artifact_uri": (
            "runs:/0123456789abcdef0123456789abcdef/reference/reference.csv"
        ),
        "reference_artifact_sha256": "a" * 64,
        "reference_rows": 84,
        "reference_columns": 162,
        "reference_dataset_role": "held_out_test_partition",
    }

    monkeypatch.setattr(
        "app.api.routes.monitoring.create_reference_baseline_for_version",
        lambda **kwargs: expected,
    )

    response = client.post(
        "/api/v1/monitoring/models/titanic-survival/versions/1/baseline",
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json() == expected


def test_monitoring_runs_drift_analysis(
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

    expected = {
        "id": "8b9f9ba7-9e86-4ca6-b4d7-0b10d93da3e9",
        "model_name": "titanic-survival",
        "model_version": "1",
        "lookback_days": 7,
        "reference_rows": 84,
        "current_rows": 50,
        "total_columns": 162,
        "drifted_columns_count": 2,
        "drift_share": 2 / 162,
        "drift_detected": False,
        "prediction_drift_detected": False,
        "drifted_columns": [
            "Age",
            "Fare",
        ],
        "column_results": {},
        "window_start": "2026-11-23T00:00:00+00:00",
        "window_end": "2026-11-30T00:00:00+00:00",
        "generated_at": "2026-11-30T00:00:00+00:00",
    }

    def fake_analysis(**kwargs):

        assert kwargs["model_name"] == "titanic-survival"
        assert kwargs["version"] == 1
        assert kwargs["lookback_days"] == 7

        return expected

    monkeypatch.setattr(
        "app.api.routes.monitoring.create_drift_analysis",
        fake_analysis,
    )

    response = client.post(
        (
            "/api/v1/monitoring/models/titanic-survival/"
            "versions/1/drift?lookback_days=7"
        ),
        headers=headers,
    )

    assert response.status_code == 200
    assert response.json() == expected


def test_extract_drift_summary():

    report_data = {
        "metrics": [
            {
                "metric_name": "DriftedColumnsCount",
                "config": {
                    "drift_share": 0.5,
                },
                "value": {
                    "count": 2,
                    "share": 2 / 3,
                },
            },
            {
                "metric_name": "ValueDrift(column=Age)",
                "config": {
                    "column": "Age",
                    "method": "psi",
                    "threshold": 0.1,
                },
                "value": 0.24,
            },
            {
                "metric_name": "ValueDrift(column=Fare)",
                "config": {
                    "column": "Fare",
                    "method": "psi",
                    "threshold": 0.1,
                },
                "value": 0.18,
            },
            {
                "metric_name": "ValueDrift(column=__model_prediction__)",
                "config": {
                    "column": "__model_prediction__",
                    "method": "psi",
                    "threshold": 0.1,
                },
                "value": 0.02,
            },
        ]
    }

    result = extract_drift_summary(
        report_data
    )

    assert result["drift_detected"] is True

    assert result["drifted_columns_count"] == 2

    assert result["total_columns"] == 3

    assert result["drifted_columns"] == [
        "Age",
        "Fare",
    ]

    assert result["prediction_drift_detected"] is False