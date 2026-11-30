
def authenticate(client, pairing_code, origin):

    response = client.post(
        "/api/v1/auth/pair",
        json={
            "pairing_code": pairing_code,
        },
        headers={
            "Origin": origin,
        },
    )

    assert response.status_code == 200

    return {
        "Authorization": (
            f"Bearer {response.json()['access_token']}"
        )
    }


def create_preprocessing_run(
    client,
    headers,
):

    lines = [
        "PassengerId,value,group,Survived"
    ]

    for index in range(40):

        lines.append(
            f"{index + 1},{index * 10},"
            f"{'A' if index % 2 else 'B'},"
            f"{index % 2}"
        )

    content = "\n".join(lines) + "\n"

    upload = client.post(
        "/api/v1/datasets/upload",
        headers=headers,
        files={
            "file": (
                "lifecycle-test.csv",
                content,
                "text/csv",
            )
        },
    )

    assert upload.status_code == 201

    source = upload.json()

    preprocessing = client.post(
        f"/api/v1/preprocessing/datasets/{source['id']}/run",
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

    assert preprocessing.status_code == 201

    return source, preprocessing.json()


def test_dataset_deletion_respects_preprocessing_dependencies(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    source, run = create_preprocessing_run(
        client,
        headers,
    )

    # The original source dataset is in use.
    source_delete = client.delete(
        f"/api/v1/datasets/{source['id']}",
        headers=headers,
    )

    assert source_delete.status_code == 409

    # Prepared training dataset cannot be deleted independently.
    train_delete = client.delete(
        f"/api/v1/datasets/{run['train_dataset_id']}",
        headers=headers,
    )

    assert train_delete.status_code == 409

    # Prepared test dataset cannot be deleted independently.
    test_delete = client.delete(
        f"/api/v1/datasets/{run['test_dataset_id']}",
        headers=headers,
    )

    assert test_delete.status_code == 409


def test_preprocessing_deletion_removes_generated_resources(
    runtime_client,
    allowed_origin,
    tmp_path,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    source, run = create_preprocessing_run(
        client,
        headers,
    )

    storage = tmp_path / "datasets"

    train_path = storage / f"{run['train_dataset_id']}.csv"
    test_path = storage / f"{run['test_dataset_id']}.csv"
    artifact_path = storage / f"{run['id']}.joblib"

    assert train_path.exists()
    assert test_path.exists()
    assert artifact_path.exists()

    response = client.delete(
        f"/api/v1/preprocessing/runs/{run['id']}",
        headers=headers,
    )

    assert response.status_code == 200

    result = response.json()

    assert result["success"] is True

    # Generated files must be removed.
    assert not train_path.exists()
    assert not test_path.exists()
    assert not artifact_path.exists()

    # Generated dataset metadata must be removed.
    for dataset_id in [
        run["train_dataset_id"],
        run["test_dataset_id"],
    ]:

        detail = client.get(
            f"/api/v1/datasets/{dataset_id}",
            headers=headers,
        )

        assert detail.status_code == 404

    # Preprocessing history must be removed.
    history = client.get(
        "/api/v1/preprocessing/runs",
        headers=headers,
    )

    assert history.status_code == 200
    assert history.json()["total"] == 0

    # Original uploaded dataset is retained.
    source_detail = client.get(
        f"/api/v1/datasets/{source['id']}",
        headers=headers,
    )

    assert source_detail.status_code == 200

    # Once the preprocessing dependency is removed,
    # the original dataset can now be deleted.
    source_delete = client.delete(
        f"/api/v1/datasets/{source['id']}",
        headers=headers,
    )

    assert source_delete.status_code == 200


def test_preprocessing_deletion_is_blocked_by_training_run(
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

    _, preprocessing = create_preprocessing_run(
        client,
        headers,
    )

    # Avoid submitting a real Celery job in this API test.
    monkeypatch.setattr(
        "app.api.routes.training.execute_training_job.delay",
        lambda training_run_id: None,
    )

    training = client.post(
        (
            "/api/v1/training/preprocessing-runs/"
            f"{preprocessing['id']}/train"
        ),
        headers=headers,
        json={
            "model_names": [
                "logistic_regression",
            ],
            "cv_folds": 3,
            "random_state": 42,
            "selection_metric": "f1_weighted",
        },
    )

    assert training.status_code == 202

    training_run = training.json()

    # Parent preprocessing deletion must be blocked.
    response = client.delete(
        f"/api/v1/preprocessing/runs/{preprocessing['id']}",
        headers=headers,
    )

    assert response.status_code == 409

    assert training_run["id"] in response.json()["detail"]


def test_active_training_run_cannot_be_deleted(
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

    _, preprocessing = create_preprocessing_run(
        client,
        headers,
    )

    monkeypatch.setattr(
        "app.api.routes.training.execute_training_job.delay",
        lambda training_run_id: None,
    )

    training = client.post(
        (
            "/api/v1/training/preprocessing-runs/"
            f"{preprocessing['id']}/train"
        ),
        headers=headers,
        json={
            "model_names": [
                "logistic_regression",
            ],
            "cv_folds": 3,
            "random_state": 42,
            "selection_metric": "f1_weighted",
        },
    )

    assert training.status_code == 202

    training_run_id = training.json()["id"]

    response = client.delete(
        f"/api/v1/training/runs/{training_run_id}",
        headers=headers,
    )

    assert response.status_code == 409
    assert "currently queued" in response.json()["detail"]
