# from app.models.training_run import TrainingRun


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


def create_preprocessing_run(client, headers):

    lines = [
        "PassengerId,value,group,Survived"
    ]

    for index in range(40):

        value = (
            ""
            if index in (2, 8)
            else str(index * 10)
        )

        group = "A" if index % 3 else "B"
        survived = index % 2

        lines.append(
            f"{index + 1},{value},{group},{survived}"
        )

    content = "\n".join(lines) + "\n"

    upload_response = client.post(
        "/api/v1/datasets/upload",
        headers=headers,
        files={
            "file": (
                "training-sample.csv",
                content,
                "text/csv",
            )
        },
    )

    assert upload_response.status_code == 201

    dataset = upload_response.json()

    preprocessing_response = client.post(
        f"/api/v1/preprocessing/datasets/{dataset['id']}/run",
        headers=headers,
        json={
            "target_column": "Survived",
            "task_type": "classification",
            "test_size": 0.25,
            "random_state": 42,
            "ignored_columns": ["PassengerId"],
            "numeric_columns": ["value"],
            "categorical_columns": ["group"],
            "numeric_imputation": "median",
            "categorical_imputation": "most_frequent",
            "scaling": "standard",
            "drop_duplicates": True,
            "max_categories": 50,
        },
    )

    assert preprocessing_response.status_code == 201

    return preprocessing_response.json()


def test_training_requires_authentication(runtime_client):

    client, _ = runtime_client

    response = client.post(
        "/api/v1/training/preprocessing-runs/example/train",
        json={
            "model_names": ["random_forest"],
        },
    )

    assert response.status_code == 401


def test_training_job_is_created_and_queued(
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

    preprocessing_run = create_preprocessing_run(
        client,
        headers,
    )

    queued_jobs = []

    monkeypatch.setattr(
        "app.api.routes.training.execute_training_job.delay",
        lambda run_id: queued_jobs.append(run_id),
    )

    response = client.post(
        (
            f"/api/v1/training/preprocessing-runs/"
            f"{preprocessing_run['id']}/train"
        ),
        headers=headers,
        json={
            "model_names": [
                "logistic_regression",
                "decision_tree",
                "random_forest",
            ],
            "cv_folds": 3,
            "random_state": 42,
            "selection_metric": "f1_weighted",
        },
    )

    assert response.status_code == 202

    training_run = response.json()

    assert training_run["status"] == "queued"

    assert training_run["preprocessing_run_id"] == preprocessing_run["id"]

    assert training_run["config"]["model_names"] == [
        "logistic_regression",
        "decision_tree",
        "random_forest",
    ]

    assert queued_jobs == [training_run["id"]]

    # Verify the job is persisted in the database.
    history = client.get(
        "/api/v1/training/runs",
        headers=headers,
    )

    assert history.status_code == 200
    assert history.json()["total"] == 1
    assert history.json()["items"][0]["id"] == training_run["id"]

    detail = client.get(
        f"/api/v1/training/runs/{training_run['id']}",
        headers=headers,
    )

    assert detail.status_code == 200
    assert detail.json()["status"] == "queued"


def test_training_rejects_regression_model_for_classification(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    preprocessing_run = create_preprocessing_run(
        client,
        headers,
    )

    response = client.post(
        (
            f"/api/v1/training/preprocessing-runs/"
            f"{preprocessing_run['id']}/train"
        ),
        headers=headers,
        json={
            "model_names": ["linear_regression"],
        },
    )

    assert response.status_code == 422
    assert "not valid for classification" in response.json()["detail"]