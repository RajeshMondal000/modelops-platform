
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
