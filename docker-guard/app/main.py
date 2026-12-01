import json
import os
import re
from contextlib import asynccontextmanager
from urllib.parse import parse_qs

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import Response


DOCKER_SOCKET_PATH = os.getenv(
    "DOCKER_SOCKET_PATH",
    "/var/run/docker.sock",
)
MODEL_SERVING_IMAGE = os.getenv(
    "MODEL_SERVING_IMAGE",
    "modelops-serving:0.1.0",
)
MODEL_SERVING_NETWORK = os.getenv(
    "MODEL_SERVING_NETWORK",
    "modelops-serving",
)
RESOURCE_PROFILE_LIMITS = {
    "small": {
        "memory_bytes": 512 * 1024 * 1024,
        "cpu_nanos": 500_000_000,
        "pids_limit": 64,
    },
    "standard": {
        "memory_bytes": 1024 * 1024 * 1024,
        "cpu_nanos": 1_000_000_000,
        "pids_limit": 128,
    },
    "large": {
        "memory_bytes": 2 * 1024 * 1024 * 1024,
        "cpu_nanos": 2_000_000_000,
        "pids_limit": 256,
    },
}

UUID_PATTERN = (
    r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-"
    r"[0-9a-f]{4}-[0-9a-f]{12}"
)
CONTAINER_NAME_PATTERN = re.compile(
    rf"^modelops-serving-{UUID_PATTERN}$"
)
API_VERSION_PREFIX = re.compile(r"^/v\d+\.\d+(?P<path>/.*)$")


def normalize_engine_path(path: str) -> str:
    match = API_VERSION_PREFIX.fullmatch(path)
    return match.group("path") if match else path


def _query_name(request: Request) -> str | None:
    parsed = parse_qs(request.url.query)
    values = parsed.get("name") or []
    return values[0] if values else None


def _validate_create_body(request: Request, body: bytes) -> None:
    name = _query_name(request)
    if not name or not CONTAINER_NAME_PATTERN.fullmatch(name):
        raise HTTPException(403, detail="Container name is not permitted.")

    try:
        payload = json.loads(body.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(400, detail="Container create body must be JSON.") from exc

    deployment_id = name.removeprefix("modelops-serving-")
    allowed_top_level = {
        "Image",
        "Env",
        "Labels",
        "HostConfig",
        "NetworkingConfig",
    }
    if set(payload) - allowed_top_level:
        raise HTTPException(403, detail="Unexpected container configuration field.")

    labels = payload.get("Labels") or {}
    if (
        payload.get("Image") != MODEL_SERVING_IMAGE
        or labels.get("com.modelops.managed") != "true"
        or labels.get("com.modelops.role") != "model-serving"
        or labels.get("com.modelops.deployment_id") != deployment_id
    ):
        raise HTTPException(403, detail="Container image or ownership labels are not permitted.")

    env_items = payload.get("Env") or []
    env = {}
    for item in env_items:
        if not isinstance(item, str) or "=" not in item:
            raise HTTPException(403, detail="Invalid container environment configuration.")
        key, value = item.split("=", 1)
        if key in env:
            raise HTTPException(403, detail="Duplicate container environment variable.")
        env[key] = value

    allowed_env = {
        "MODEL_NAME",
        "MODEL_VERSION",
        "MLFLOW_TRACKING_URI",
        "MLFLOW_ALLOW_MODEL_CODE_EXECUTION",
        "TMPDIR",
        "XDG_CACHE_HOME",
    }
    if set(env) - allowed_env:
        raise HTTPException(403, detail="Unexpected container environment variable.")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}", env.get("MODEL_NAME", "")):
        raise HTTPException(403, detail="Invalid model name.")
    if not re.fullmatch(r"[1-9][0-9]*", env.get("MODEL_VERSION", "")):
        raise HTTPException(403, detail="Invalid model version.")
    if env.get("MLFLOW_TRACKING_URI") != "http://mlflow:5000":
        raise HTTPException(403, detail="Unexpected MLflow tracking URI.")
    if (
        labels.get("com.modelops.model_name") != env.get("MODEL_NAME")
        or labels.get("com.modelops.model_version") != env.get("MODEL_VERSION")
        or env.get("MLFLOW_ALLOW_MODEL_CODE_EXECUTION") != "true"
    ):
        raise HTTPException(403, detail="Model identity or execution settings are not permitted.")

    resource_profile = labels.get("com.modelops.resource_profile")
    if not isinstance(resource_profile, str):
        raise HTTPException(403, detail="Serving resource profile is not permitted.")
    profile_limits = RESOURCE_PROFILE_LIMITS.get(resource_profile)
    if profile_limits is None:
        raise HTTPException(403, detail="Serving resource profile is not permitted.")

    host = payload.get("HostConfig") or {}
    allowed_host_fields = {
        "NetworkMode",
        "Memory",
        "MemorySwap",
        "NanoCpus",
        "PidsLimit",
        "ReadonlyRootfs",
        "CapDrop",
        "SecurityOpt",
        "Tmpfs",
        "RestartPolicy",
        "LogConfig",
    }
    if set(host) - allowed_host_fields:
        raise HTTPException(403, detail="Unexpected Docker host configuration field.")
    if (
        host.get("Privileged") is True
        or host.get("Binds")
        or host.get("Mounts")
        or host.get("Devices")
        or host.get("DeviceRequests")
        or host.get("CapAdd")
        or host.get("NetworkMode") != MODEL_SERVING_NETWORK
        or host.get("ReadonlyRootfs") is not True
        or "ALL" not in (host.get("CapDrop") or [])
        or "no-new-privileges:true" not in (host.get("SecurityOpt") or [])
        or host.get("Tmpfs") != {"/tmp": "rw,noexec,nosuid,size=64m"}
        or host.get("RestartPolicy") != {"Name": "unless-stopped"}
        or host.get("LogConfig") != {
            "Type": "json-file",
            "Config": {"max-size": "10m", "max-file": "3"},
        }
    ):
        raise HTTPException(403, detail="Container security configuration is not permitted.")

    try:
        requested_memory = int(host.get("Memory") or 0)
        requested_memory_swap = int(host.get("MemorySwap") or 0)
        requested_cpu = int(host.get("NanoCpus") or 0)
        requested_pids = int(host.get("PidsLimit") or 0)
    except (TypeError, ValueError) as exc:
        raise HTTPException(403, detail="Invalid container resource limits.") from exc

    if (
        requested_memory != profile_limits["memory_bytes"]
        or requested_memory_swap != profile_limits["memory_bytes"]
        or requested_cpu != profile_limits["cpu_nanos"]
        or requested_pids != profile_limits["pids_limit"]
    ):
        raise HTTPException(
            403,
            detail="Container resource limits do not match the selected profile.",
        )

    endpoint_config = payload.get("NetworkingConfig", {}).get("EndpointsConfig", {})
    if set(endpoint_config) != {MODEL_SERVING_NETWORK}:
        raise HTTPException(403, detail="Container must use only the dedicated serving network.")
    networking = endpoint_config[MODEL_SERVING_NETWORK]
    if (
        set(networking) != {"Aliases"}
        or f"deployment-{deployment_id}" not in (networking.get("Aliases") or [])
    ):
        raise HTTPException(403, detail="Container network alias is not permitted.")


def _is_managed_list_query(request: Request) -> bool:
    raw_filters = parse_qs(request.url.query).get("filters", [""])[0]
    try:
        filters = json.loads(raw_filters)
    except Exception:
        return False
    labels = filters.get("label") or []
    return (
        "com.modelops.managed=true" in labels
        and "com.modelops.role=model-serving" in labels
    )


def _validate_observability_query(
    request: Request,
    operation: str,
) -> None:
    query = parse_qs(
        request.url.query,
        keep_blank_values=True,
    )

    if operation == "stats":
        if query != {"stream": ["false"]}:
            raise HTTPException(
                403,
                detail="Only one-shot container statistics are permitted.",
            )
        return

    if operation == "logs":
        expected_keys = {
            "stdout",
            "stderr",
            "timestamps",
            "tail",
        }

        if set(query) != expected_keys:
            raise HTTPException(
                403,
                detail="Container logs require bounded stdout and stderr retrieval.",
            )

        if (
            query.get("stdout") != ["1"]
            or query.get("stderr") != ["1"]
            or query.get("timestamps") != ["1"]
        ):
            raise HTTPException(
                403,
                detail="Invalid container log options.",
            )

        tail_values = query.get("tail", [])

        if len(tail_values) != 1 or not tail_values[0].isdigit():
            raise HTTPException(
                403,
                detail="Invalid container log limit.",
            )

        tail = int(tail_values[0])

        if not 1 <= tail <= 500:
            raise HTTPException(
                403,
                detail="Container log retrieval is limited to 500 lines.",
            )

        return

    raise HTTPException(
        403,
        detail="Container observability operation is not permitted.",
    )


def validate_docker_request(request: Request, body: bytes) -> None:
    method = request.method.upper()
    path = normalize_engine_path(request.url.path)

    if method == "GET" and path in {"/version", "/_ping"}:
        return

    if method == "GET" and path == "/containers/json":
        if _is_managed_list_query(request):
            return
        raise HTTPException(403, detail="Container listing must be restricted to ModelOps containers.")

    if method == "POST" and path == "/containers/create":
        _validate_create_body(request, body)
        return

    match = re.fullmatch(
        rf"/containers/(modelops-serving-{UUID_PATTERN})/json",
        path,
    )
    if method == "GET" and match:
        return

    match = re.fullmatch(
        rf"/containers/(modelops-serving-{UUID_PATTERN})/(stats|logs)",
        path,
    )
    if method == "GET" and match:
        operation = match.group(2)
        _validate_observability_query(
            request,
            operation,
        )
        return

    match = re.fullmatch(
        rf"/containers/(modelops-serving-{UUID_PATTERN})/(start|stop|restart)",
        path,
    )
    if method == "POST" and match:
        return

    match = re.fullmatch(
        rf"/containers/(modelops-serving-{UUID_PATTERN})",
        path,
    )
    if method == "DELETE" and match:
        query = parse_qs(request.url.query)
        if query.get("force", ["false"])[0].lower() not in {"0", "false"}:
            raise HTTPException(403, detail="Forced container deletion is disabled.")
        if query.get("v", ["false"])[0].lower() not in {"0", "false"}:
            raise HTTPException(403, detail="Volume deletion is disabled.")
        return

    # Intentionally deny exec, attach, archive, export, prune,
    # image, volume, network, build, arbitrary stats/log access,
    # and all other Docker API operations.
    raise HTTPException(403, detail="Docker API operation is not allowlisted.")


@asynccontextmanager
async def lifespan(app: FastAPI):
    transport = httpx.AsyncHTTPTransport(uds=DOCKER_SOCKET_PATH)
    app.state.engine_client = httpx.AsyncClient(
        transport=transport,
        base_url="http://docker-engine",
        timeout=60.0,
    )
    try:
        yield
    finally:
        await app.state.engine_client.aclose()


app = FastAPI(
    title="ModelOps Docker API Guard",
    version="0.1.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)


@app.get("/health/live", include_in_schema=False)
async def health_live():
    return {"status": "alive", "service": "docker-api-guard"}


@app.api_route("/{path:path}", methods=["GET", "POST", "DELETE"], include_in_schema=False)
async def docker_api_proxy(path: str, request: Request):
    body = await request.body()
    validate_docker_request(request, body)

    client: httpx.AsyncClient = request.app.state.engine_client
    # Keep the API-version prefix for the Docker Engine; path normalization
    # is used only for allowlist matching above.
    upstream_path = request.url.path
    try:
        upstream = await client.request(
            method=request.method,
            url=upstream_path,
            params=request.query_params,
            content=body if body else None,
            headers={
                "Content-Type": request.headers.get("content-type", "application/json"),
                "Accept": request.headers.get("accept", "application/json"),
            },
        )
    except httpx.RequestError as exc:
        raise HTTPException(502, detail="Could not reach the Docker Engine socket.") from exc

    response_headers = {}
    if "content-type" in upstream.headers:
        response_headers["content-type"] = upstream.headers["content-type"]
    if "docker-experimental" in upstream.headers:
        response_headers["docker-experimental"] = upstream.headers["docker-experimental"]

    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        headers=response_headers,
    )