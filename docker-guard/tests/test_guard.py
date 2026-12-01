import json
from starlette.requests import Request

from app.main import validate_docker_request
import pytest

def make_request(method: str, path: str, query: str = "") -> Request:
    raw_path = path.encode()
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method,
        "scheme": "http",
        "path": path,
        "raw_path": raw_path,
        "query_string": query.encode(),
        "headers": [],
        "client": ("127.0.0.1", 12345),
        "server": ("docker-api-guard", 2375),
    }
    return Request(scope)


def valid_payload():
    deployment_id = "12345678-1234-5678-1234-567812345678"
    return {
        "Image": "modelops-serving:0.1.0",
        "Env": [
            "MODEL_NAME=demo-model",
            "MODEL_VERSION=1",
            "MLFLOW_TRACKING_URI=http://mlflow:5000",
            "MLFLOW_ALLOW_MODEL_CODE_EXECUTION=true",
            "TMPDIR=/tmp",
            "XDG_CACHE_HOME=/tmp/.cache",
        ],
        "Labels": {
            "com.modelops.managed": "true",
            "com.modelops.role": "model-serving",
            "com.modelops.deployment_id": deployment_id,
            "com.modelops.model_name": "demo-model",
            "com.modelops.model_version": "1",
            "com.modelops.resource_profile": "standard",
        },
        "HostConfig": {
            "NetworkMode": "modelops-serving",
            "Memory": 1024 * 1024 * 1024,
            "NanoCpus": 1_000_000_000,
            "PidsLimit": 128,
            "ReadonlyRootfs": True,
            "CapDrop": ["ALL"],
            "SecurityOpt": ["no-new-privileges:true"],
            "Tmpfs": {"/tmp": "rw,noexec,nosuid,size=64m"},
            "RestartPolicy": {"Name": "unless-stopped"},
            "LogConfig": {
                "Type": "json-file",
                "Config": {"max-size": "10m", "max-file": "3"},
            },
            "MemorySwap": 1024 * 1024 * 1024,
        },
        "NetworkingConfig": {
            "EndpointsConfig": {
                "modelops-serving": {
                    "Aliases": [f"deployment-{deployment_id}"],
                },
            },
        },
    }


def test_allows_version_probe():
    validate_docker_request(make_request("GET", "/version"), b"")


def test_allows_managed_container_inspect():
    name = "modelops-serving-12345678-1234-5678-1234-567812345678"
    validate_docker_request(make_request("GET", f"/v1.51/containers/{name}/json"), b"")


def test_blocks_container_logs_even_for_managed_container():
    name = "modelops-serving-12345678-1234-5678-1234-567812345678"
    try:
        validate_docker_request(make_request("GET", f"/v1.51/containers/{name}/logs"), b"")
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 403
    else:
        raise AssertionError("logs endpoint should be blocked")


def test_allows_only_hardened_container_creation():
    name = "modelops-serving-12345678-1234-5678-1234-567812345678"
    request = make_request("POST", "/v1.51/containers/create", f"name={name}")
    validate_docker_request(request, json.dumps(valid_payload()).encode())


def test_blocks_privileged_container_creation():
    name = "modelops-serving-12345678-1234-5678-1234-567812345678"
    payload = valid_payload()
    payload["HostConfig"]["Privileged"] = True
    request = make_request("POST", "/v1.51/containers/create", f"name={name}")
    try:
        validate_docker_request(request, json.dumps(payload).encode())
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 403
    else:
        raise AssertionError("privileged container creation should be blocked")

def test_blocks_resource_limits_above_selected_profile():
    name = "modelops-serving-12345678-1234-5678-1234-567812345678"
    payload = valid_payload()
    payload["HostConfig"]["Memory"] = 2 * 1024 * 1024 * 1024
    payload["HostConfig"]["MemorySwap"] = 2 * 1024 * 1024 * 1024
    request = make_request("POST", "/v1.51/containers/create", f"name={name}")

    try:
        validate_docker_request(request, json.dumps(payload).encode())
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 403
    else:
        raise AssertionError("resource limits that do not match the profile must be blocked")


def test_blocks_unknown_resource_profile():
    name = "modelops-serving-12345678-1234-5678-1234-567812345678"
    payload = valid_payload()
    payload["Labels"]["com.modelops.resource_profile"] = "unlimited"
    request = make_request("POST", "/v1.51/containers/create", f"name={name}")

    try:
        validate_docker_request(request, json.dumps(payload).encode())
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 403
    else:
        raise AssertionError("unknown resource profiles must be blocked")


def test_allows_one_shot_container_stats():
    name = "modelops-serving-12345678-1234-5678-1234-567812345678"

    request = make_request(
        "GET",
        f"/v1.51/containers/{name}/stats",
        "stream=false",
    )

    validate_docker_request(request, b"")


def test_blocks_streaming_container_stats():
    name = "modelops-serving-12345678-1234-5678-1234-567812345678"

    request = make_request(
        "GET",
        f"/v1.51/containers/{name}/stats",
        "stream=true",
    )

    try:
        validate_docker_request(request, b"")
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 403
    else:
        raise AssertionError("Streaming container stats must be blocked.")


def test_allows_bounded_container_logs():
    name = "modelops-serving-12345678-1234-5678-1234-567812345678"

    request = make_request(
        "GET",
        f"/v1.51/containers/{name}/logs",
        "stdout=1&stderr=1&timestamps=1&tail=200",
    )

    validate_docker_request(request, b"")


def test_blocks_unbounded_container_log_tail():
    name = "modelops-serving-12345678-1234-5678-1234-567812345678"

    request = make_request(
        "GET",
        f"/v1.51/containers/{name}/logs",
        "stdout=1&stderr=1&timestamps=1&tail=10000",
    )

    try:
        validate_docker_request(request, b"")
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 403
    else:
        raise AssertionError("Unbounded container logs must be blocked.")


@pytest.mark.parametrize(
    "method,path,query",
    [
        (
            "GET",
            "/v1.51/containers/"
            "modelops-serving-12345678-1234-5678-1234-567812345678/stats",
            "stream=false&unexpected=1",
        ),
        (
            "GET",
            "/v1.51/containers/"
            "modelops-serving-12345678-1234-5678-1234-567812345678/logs",
            "stdout=1&stderr=1&timestamps=1&tail=20&tail=30",
        ),
        (
            "GET",
            "/v1.51/containers/"
            "unmanaged-container/stats",
            "stream=false",
        ),
        (
            "POST",
            "/v1.51/containers/"
            "modelops-serving-12345678-1234-5678-1234-567812345678/logs",
            "stdout=1&stderr=1&timestamps=1&tail=20",
        ),
    ],
)
def test_blocks_invalid_or_unmanaged_observability_requests(
    method,
    path,
    query,
):
    request = make_request(
        method,
        path,
        query,
    )

    with pytest.raises(Exception) as exc_info:
        validate_docker_request(request, b"")

    assert getattr(exc_info.value, "status_code", None) == 403