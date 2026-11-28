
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


def test_profile_requires_authentication(runtime_client):

    client, _ = runtime_client

    response = client.get(
        "/api/v1/datasets/example-id/profile"
    )

    assert response.status_code == 401


def test_profile_returns_column_statistics(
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
        "age,score,city,active,joined,empty\n"
        "23,88.5,Kolkata,true,2024-01-01,\n"
        "24,91.0,Delhi,false,2024-01-02,\n"
        ",76.5,Kolkata,true,2024-01-03,\n"
    )

    upload = client.post(
        "/api/v1/datasets/upload",
        headers=headers,
        files={
            "file": (
                "profile-test.csv",
                csv_content,
                "text/csv",
            )
        },
    )

    assert upload.status_code == 201

    dataset_id = upload.json()["id"]

    response = client.get(
        f"/api/v1/datasets/{dataset_id}/profile",
        headers=headers,
    )

    assert response.status_code == 200

    profile = response.json()

    assert profile["row_count"] == 3
    assert profile["column_count"] == 6
    assert profile["total_cells"] == 18
    assert profile["missing_cells"] == 4
    assert profile["rows_with_missing_values"] == 3

    columns = {
        column["name"]: column
        for column in profile["columns"]
    }

    assert columns["age"]["inferred_type"] == "integer"
    assert columns["age"]["missing_count"] == 1
    assert columns["age"]["unique_count"] == 2

    assert columns["score"]["inferred_type"] == "float"

    assert columns["city"]["inferred_type"] == "categorical"

    assert columns["active"]["inferred_type"] == "boolean"

    assert columns["joined"]["inferred_type"] == "datetime"

    assert columns["empty"]["inferred_type"] == "empty"

    age_stats = columns["age"]["numeric_stats"]

    assert age_stats["minimum"] == 23
    assert age_stats["maximum"] == 24
    assert age_stats["mean"] == 23.5
    assert age_stats["median"] == 23.5
    assert age_stats["standard_deviation"] == 0.5
    assert age_stats["median_is_approximate"] is False

    city_top_values = columns["city"]["top_values"]

    assert city_top_values[0] == {
        "value": "Kolkata",
        "count": 2,
    }

    quality = profile["quality_summary"]

    assert set(quality["columns_with_missing_values"]) == {
        "age",
        "empty",
    }

    assert quality["empty_columns"] == ["empty"]


def test_profile_rejects_unknown_dataset(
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
        "/api/v1/datasets/unknown-id/profile",
        headers=headers,
    )

    assert response.status_code == 404
