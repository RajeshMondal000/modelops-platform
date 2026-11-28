
def authenticate(client, pairing_code, allowed_origin):

    response = client.post(
        "/api/v1/auth/pair",
        json={"pairing_code": pairing_code},
        headers={"Origin": allowed_origin},
    )

    assert response.status_code == 200

    token = response.json()["access_token"]

    return {
        "Authorization": f"Bearer {token}"
    }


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


def test_dataset_endpoints_require_authentication(runtime_client):

    client, _ = runtime_client

    response = client.get("/api/v1/datasets")

    assert response.status_code == 401


def test_upload_list_details_and_preview(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    csv_content = (
        "name,age,city\n"
        "Alice,23,Kolkata\n"
        "Bob,24,Delhi\n"
        "Charlie,22,Mumbai\n"
    )

    upload_response = upload_csv(
        client,
        headers,
        "students.csv",
        csv_content,
    )

    assert upload_response.status_code == 201

    dataset = upload_response.json()

    assert dataset["filename"] == "students.csv"
    assert dataset["file_format"] == "csv"
    assert dataset["row_count"] == 3
    assert dataset["columns"] == ["name", "age", "city"]
    assert dataset["size_bytes"] == len(csv_content.encode("utf-8"))
    assert len(dataset["sha256"]) == 64

    dataset_id = dataset["id"]

    # List datasets.
    list_response = client.get(
        "/api/v1/datasets",
        headers=headers,
    )

    assert list_response.status_code == 200

    list_data = list_response.json()

    assert list_data["total"] == 1
    assert len(list_data["items"]) == 1
    assert list_data["items"][0]["id"] == dataset_id

    # Fetch metadata.
    detail_response = client.get(
        f"/api/v1/datasets/{dataset_id}",
        headers=headers,
    )

    assert detail_response.status_code == 200
    assert detail_response.json()["filename"] == "students.csv"

    # Preview two rows.
    preview_response = client.get(
        f"/api/v1/datasets/{dataset_id}/preview?limit=2",
        headers=headers,
    )

    assert preview_response.status_code == 200

    preview = preview_response.json()

    assert preview["columns"] == ["name", "age", "city"]
    assert preview["returned_rows"] == 2
    assert preview["total_rows"] == 3
    assert preview["has_more"] is True

    assert preview["rows"][0] == ["Alice", "23", "Kolkata"]
    assert preview["rows"][1] == ["Bob", "24", "Delhi"]


def test_upload_rejects_non_csv_files(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    response = upload_csv(
        client,
        headers,
        "document.txt",
        "hello world",
    )

    assert response.status_code == 415


def test_upload_rejects_malformed_csv(
    runtime_client,
    allowed_origin,
):

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    malformed_csv = (
        "name,age,city\n"
        "Alice,23,Kolkata\n"
        "Bob,24\n"
    )

    response = upload_csv(
        client,
        headers,
        "malformed.csv",
        malformed_csv,
    )

    assert response.status_code == 422

    list_response = client.get(
        "/api/v1/datasets",
        headers=headers,
    )

    assert list_response.json()["total"] == 0


def test_upload_rejects_oversized_file(
    runtime_client,
    allowed_origin,
    monkeypatch,
):

    from app.core.config import settings

    client, pairing_code = runtime_client

    headers = authenticate(
        client,
        pairing_code,
        allowed_origin,
    )

    monkeypatch.setattr(
        settings,
        "max_dataset_size_mb",
        1,
    )

    oversized_content = (
        "value\n" + ("x" * (1024 * 1024 + 100))
    )

    response = upload_csv(
        client,
        headers,
        "large.csv",
        oversized_content,
    )

    assert response.status_code == 413


def test_delete_dataset_removes_metadata_and_file(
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

    response = upload_csv(
        client,
        headers,
        "delete-me.csv",
        "id,value\n1,100\n2,200\n",
    )

    assert response.status_code == 201

    dataset = response.json()
    dataset_id = dataset["id"]

    stored_file = tmp_path / "datasets" / f"{dataset_id}.csv"

    assert stored_file.exists()

    delete_response = client.delete(
        f"/api/v1/datasets/{dataset_id}",
        headers=headers,
    )

    assert delete_response.status_code == 200
    assert delete_response.json()["success"] is True

    assert not stored_file.exists()

    detail_response = client.get(
        f"/api/v1/datasets/{dataset_id}",
        headers=headers,
    )

    assert detail_response.status_code == 404

    list_response = client.get(
        "/api/v1/datasets",
        headers=headers,
    )

    assert list_response.json()["total"] == 0
