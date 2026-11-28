
import csv

from pathlib import Path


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


def create_source_dataset(client, headers):

    lines = [
        "PassengerId,value,group,Survived"
    ]

    for index in range(20):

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

    response = client.post(
        "/api/v1/datasets/upload",
        headers=headers,
        files={
            "file": (
                "titanic-sample.csv",
                content,
                "text/csv",
            )
        },
    )

    assert response.status_code == 201

    return response.json()


def upload_csv(client, headers, filename, content):

    return client.post(
        "/api/v1/datasets/upload",
        headers=headers,
        files={
            "file": (
                filename,
                content,
                "text/csv",
            )
        },
    )


def test_preprocessing_requires_authentication(runtime_client):

    client, _ = runtime_client

    response = client.post(
        "/api/v1/preprocessing/datasets/example-id/run",
        json={
            "target_column": "Survived",
        },
    )

    assert response.status_code == 401


def test_preprocessing_creates_train_and_test_datasets(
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

    source = create_source_dataset(
        client,
        headers,
    )

    source_id = source["id"]

    payload = {
        "target_column": "Survived",
        "task_type": "classification",
        "test_size": 0.25,
        "random_state": 42,

        "ignored_columns": [
            "PassengerId",
        ],

        "numeric_columns": [
            "value",
        ],

        "categorical_columns": [
            "group",
        ],

        "numeric_imputation": "median",
        "categorical_imputation": "most_frequent",

        "scaling": "standard",
        "drop_duplicates": True,

        "max_categories": 50,
    }

    response = client.post(
        f"/api/v1/preprocessing/datasets/{source_id}/run",
        headers=headers,
        json=payload,
    )

    assert response.status_code == 201

    run = response.json()

    assert run["source_dataset_id"] == source_id
    assert run["target_column"] == "Survived"
    assert run["task_type"] == "classification"

    assert run["rows_before"] == 20
    assert run["duplicate_rows_removed"] == 0
    assert run["missing_target_rows_removed"] == 0
    assert run["rows_after"] == 20

    assert run["train_rows"] == 15
    assert run["test_rows"] == 5

    assert "value" in run["feature_columns"]
    assert any(
        column.startswith("group_")
        for column in run["feature_columns"]
    )

    assert "PassengerId" not in run["feature_columns"]

    train_id = run["train_dataset_id"]
    test_id = run["test_dataset_id"]

    storage = tmp_path / "datasets"

    train_path = storage / f"{train_id}.csv"
    test_path = storage / f"{test_id}.csv"

    assert train_path.exists()
    assert test_path.exists()

    # Verify transformed output schema.
    with train_path.open(
        "r",
        encoding="utf-8",
        newline="",
    ) as stream:
        train_reader = csv.reader(stream)
        train_header = next(train_reader)
        train_rows = list(train_reader)

    with test_path.open(
        "r",
        encoding="utf-8",
        newline="",
    ) as stream:
        test_reader = csv.reader(stream)
        test_header = next(test_reader)
        test_rows = list(test_reader)

    assert train_header == test_header
    assert "Survived" in train_header
    assert "PassengerId" not in train_header

    assert len(train_rows) == 15
    assert len(test_rows) == 5

    # Ensure the target is retained.
    target_index = train_header.index("Survived")

    assert {
        row[target_index]
        for row in train_rows + test_rows
    } == {"0", "1"}

    # Verify the source dataset was not overwritten.
    original = client.get(
        f"/api/v1/datasets/{source_id}",
        headers=headers,
    )

    assert original.status_code == 200
    assert original.json()["filename"] == "titanic-sample.csv"

    # Source plus two derived datasets.
    dataset_list = client.get(
        "/api/v1/datasets",
        headers=headers,
    )

    assert dataset_list.status_code == 200
    assert dataset_list.json()["total"] == 3

    # Verify preprocessing-run history.
    runs_response = client.get(
        "/api/v1/preprocessing/runs",
        headers=headers,
    )

    assert runs_response.status_code == 200
    assert runs_response.json()["total"] == 1


def test_preprocessing_rejects_unknown_target(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    source = create_source_dataset(
        client,
        headers,
    )

    response = client.post(
        f"/api/v1/preprocessing/datasets/{source['id']}/run",
        headers=headers,
        json={
            "target_column": "UnknownTarget",
            "task_type": "classification",
        },
    )

    assert response.status_code == 422


def test_preprocessing_rejects_conflicting_column_roles(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    source = create_source_dataset(
        client,
        headers,
    )

    response = client.post(
        f"/api/v1/preprocessing/datasets/{source['id']}/run",
        headers=headers,
        json={
            "target_column": "Survived",
            "task_type": "classification",
            "numeric_columns": ["group"],
            "categorical_columns": ["group"],
        },
    )

    assert response.status_code == 422


def test_saved_pipeline_transforms_a_new_dataset(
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

    # First dataset: fit the preprocessing pipeline.
    source = create_source_dataset(
        client,
        headers,
    )

    payload = {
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
    }

    run_response = client.post(
        f"/api/v1/preprocessing/datasets/{source['id']}/run",
        headers=headers,
        json=payload,
    )

    assert run_response.status_code == 201

    run = run_response.json()
    run_id = run["id"]

    # Verify that the fitted pipeline was persisted.
    artifact = run["config"]["preprocessor_artifact"]

    assert artifact["format"] == "joblib"
    assert artifact["artifact_version"] == 1
    assert len(artifact["sha256"]) == 64

    storage = tmp_path / "datasets"

    artifact_path = storage / artifact["storage_key"]

    assert artifact_path.exists()

    # Second dataset: different records and a new category.
    new_csv = (
        "PassengerId,value,group,extra_column\n"
        "101,200,C,hello\n"
        "102,,A,world\n"
        "103,60,B,another\n"
    )

    new_dataset_response = upload_csv(
        client,
        headers,
        "future-data.csv",
        new_csv,
    )

    assert new_dataset_response.status_code == 201

    new_dataset = new_dataset_response.json()

    # Apply the original pipeline without fitting it again.
    transform_response = client.post(
        (
            f"/api/v1/preprocessing/runs/{run_id}"
            f"/transform/{new_dataset['id']}"
        ),
        headers=headers,
    )

    assert transform_response.status_code == 201

    transformed = transform_response.json()

    assert transformed["run_id"] == run_id

    assert transformed["source_dataset_id"] == new_dataset["id"]

    assert transformed["rows_transformed"] == 3

    output_dataset = transformed["transformed_dataset"]

    assert output_dataset["row_count"] == 3

    # The output has the exact feature schema learned during training.
    assert output_dataset["columns"] == run["feature_columns"]

    # The target and additional input-only columns are not included.
    assert "Survived" not in output_dataset["columns"]
    assert "PassengerId" not in output_dataset["columns"]
    assert "extra_column" not in output_dataset["columns"]

    output_path = (
        storage
        / f"{output_dataset['id']}.csv"
    )

    assert output_path.exists()

    with output_path.open(
        "r",
        encoding="utf-8",
        newline="",
    ) as stream:

        reader = csv.reader(stream)

        output_header = next(reader)
        output_rows = list(reader)

    assert output_header == run["feature_columns"]
    assert len(output_rows) == 3

    # Original datasets remain intact.
    original_response = client.get(
        f"/api/v1/datasets/{source['id']}",
        headers=headers,
    )

    assert original_response.status_code == 200

    new_source_response = client.get(
        f"/api/v1/datasets/{new_dataset['id']}",
        headers=headers,
    )

    assert new_source_response.status_code == 200

    # The preprocessing run records this transformation.
    history_response = client.get(
        "/api/v1/preprocessing/runs",
        headers=headers,
    )

    assert history_response.status_code == 200

    saved_run = next(
        item
        for item in history_response.json()["items"]
        if item["id"] == run_id
    )

    applications = saved_run["config"]["applied_to_datasets"]

    assert len(applications) == 1

    assert applications[0]["input_dataset_id"] == new_dataset["id"]

    assert applications[0]["output_dataset_id"] == output_dataset["id"]


def test_saved_pipeline_rejects_missing_features(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    source = create_source_dataset(
        client,
        headers,
    )

    payload = {
        "target_column": "Survived",
        "task_type": "classification",
        "ignored_columns": ["PassengerId"],
        "numeric_columns": ["value"],
        "categorical_columns": ["group"],
        "scaling": "standard",
    }

    run_response = client.post(
        f"/api/v1/preprocessing/datasets/{source['id']}/run",
        headers=headers,
        json=payload,
    )

    assert run_response.status_code == 201

    run_id = run_response.json()["id"]

    # Missing the required "group" feature.
    invalid_csv = (
        "value,extra_column\n"
        "100,hello\n"
        "200,world\n"
    )

    invalid_dataset_response = upload_csv(
        client,
        headers,
        "missing-feature.csv",
        invalid_csv,
    )

    assert invalid_dataset_response.status_code == 201

    invalid_dataset = invalid_dataset_response.json()

    response = client.post(
        (
            f"/api/v1/preprocessing/runs/{run_id}"
            f"/transform/{invalid_dataset['id']}"
        ),
        headers=headers,
    )

    assert response.status_code == 422

    assert "group" in response.json()["detail"]



def test_saved_pipeline_rejects_corrupted_artifact(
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

    source = create_source_dataset(
        client,
        headers,
    )

    payload = {
        "target_column": "Survived",
        "task_type": "classification",
        "ignored_columns": ["PassengerId"],
        "numeric_columns": ["value"],
        "categorical_columns": ["group"],
        "scaling": "standard",
    }

    run_response = client.post(
        f"/api/v1/preprocessing/datasets/{source['id']}/run",
        headers=headers,
        json=payload,
    )

    assert run_response.status_code == 201

    run = run_response.json()

    artifact_key = run["config"]["preprocessor_artifact"]["storage_key"]

    artifact_path = tmp_path / "datasets" / artifact_key

    assert artifact_path.exists()

    # Simulate an altered artifact in local storage.
    artifact_path.write_bytes(b"corrupted-artifact")

    new_dataset = upload_csv(
        client,
        headers,
        "future-data.csv",
        (
            "value,group\n"
            "100,A\n"
            "200,B\n"
        ),
    )

    assert new_dataset.status_code == 201

    response = client.post(
        (
            f"/api/v1/preprocessing/runs/{run['id']}"
            f"/transform/{new_dataset.json()['id']}"
        ),
        headers=headers,
    )

    assert response.status_code == 409
    assert "checksum" in response.json()["detail"].lower()
