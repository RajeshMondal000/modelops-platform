from typing import Any
from uuid import UUID

from app import config
from app.docker_engine import DockerEngineClient, DockerEngineError
from datetime import datetime, timezone

MAX_LOG_RESPONSE_BYTES = 64 * 1024
MAX_LOG_TAIL = 500


def _to_int(value: Any) -> int:
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return 0


def decode_docker_log_stream(raw: bytes) -> str:
    """
    Decode Docker's multiplexed stdout/stderr stream.

    Docker uses an 8-byte frame header:
        byte 0: stream type
        bytes 1-3: reserved
        bytes 4-7: payload length (big-endian)
    """

    if not raw:
        return ""

    chunks: list[bytes] = []
    offset = 0

    while offset < len(raw):
        if offset + 8 > len(raw):
            # Not a valid multiplexed response; use raw text fallback.
            return raw.decode("utf-8", errors="replace")

        header = raw[offset:offset + 8]

        stream_type = header[0]
        reserved = header[1:4]

        if stream_type not in {1, 2, 3} or reserved != b"\x00\x00\x00":
            return raw.decode("utf-8", errors="replace")

        payload_size = int.from_bytes(
            header[4:8],
            byteorder="big",
        )

        payload_start = offset + 8
        payload_end = payload_start + payload_size

        if payload_end > len(raw):
            return raw.decode("utf-8", errors="replace")

        chunks.append(raw[payload_start:payload_end])
        offset = payload_end

    return b"".join(chunks).decode(
        "utf-8",
        errors="replace",
    )


def calculate_container_metrics(
    stats: dict[str, Any],
    inspect: dict[str, Any],
    deployment_id: str,
) -> dict[str, Any]:
    """
    Convert a Docker stats snapshot into a stable ModelOps metrics payload.
    """

    state_data = inspect.get("State") or {}
    health_data = state_data.get("Health") or {}
    host_config = inspect.get("HostConfig") or {}
    labels = (
        inspect.get("Config", {}).get("Labels")
        or {}
    )

    state = str(state_data.get("Status") or "unknown")
    health = health_data.get("Status")

    resource_profile = labels.get(
        "com.modelops.resource_profile",
        "standard",
    )

    profile = config.RESOURCE_PROFILES.get(
        resource_profile,
        config.RESOURCE_PROFILES["standard"],
    )

    memory_stats = stats.get("memory_stats") or {}
    memory_breakdown = memory_stats.get("stats") or {}

    configured_memory_limit = _to_int(
        host_config.get("Memory")
        or profile["memory_bytes"]
    )

    memory_limit = configured_memory_limit

    raw_memory_usage = _to_int(
        memory_stats.get("usage")
    )

    cache_bytes = _to_int(
        memory_breakdown.get(
            "inactive_file",
            memory_breakdown.get(
                "total_inactive_file",
                memory_breakdown.get("cache", 0),
            ),
        )
    )

    memory_usage = max(
        0,
        raw_memory_usage - cache_bytes,
    )

    memory_percent = None

    if memory_limit > 0:
        memory_percent = round(
            memory_usage / memory_limit * 100,
            2,
        )

    # Calculate CPU usage using the current and previous Docker snapshots.
    current_cpu = stats.get("cpu_stats") or {}
    previous_cpu = stats.get("precpu_stats") or {}

    current_cpu_usage = current_cpu.get("cpu_usage") or {}
    previous_cpu_usage = previous_cpu.get("cpu_usage") or {}

    cpu_delta = (
        _to_int(current_cpu_usage.get("total_usage"))
        - _to_int(previous_cpu_usage.get("total_usage"))
    )

    system_delta = (
        _to_int(current_cpu.get("system_cpu_usage"))
        - _to_int(previous_cpu.get("system_cpu_usage"))
    )

    online_cpus = _to_int(current_cpu.get("online_cpus"))

    if online_cpus <= 0:
        online_cpus = len(
            current_cpu_usage.get("percpu_usage") or []
        ) or 1

    cpu_percent = None

    if cpu_delta >= 0 and system_delta > 0:
        cpu_percent = round(
            (cpu_delta / system_delta) * online_cpus * 100,
            2,
        )

    pids_stats = stats.get("pids_stats") or {}

    pids_current = pids_stats.get("current")
    if pids_current is not None:
        pids_current = _to_int(pids_current)

    pids_limit = _to_int(
        host_config.get("PidsLimit")
        or profile["pids_limit"]
    )

    network_rx_bytes = 0
    network_tx_bytes = 0

    for network in (stats.get("networks") or {}).values():
        network_rx_bytes += _to_int(network.get("rx_bytes"))
        network_tx_bytes += _to_int(network.get("tx_bytes"))

    return {
        "deployment_id": deployment_id,
        "available": state == "running",
        "sampled_at": datetime.now(timezone.utc).isoformat(),
        "runtime_state": state,
        "health": health,
        "ready": state == "running" and health == "healthy",
        "resource_profile": resource_profile,
        "cpu_percent": cpu_percent,
        "memory_usage_bytes": memory_usage,
        "memory_limit_bytes": memory_limit,
        "memory_percent": memory_percent,
        "pids_current": pids_current,
        "pids_limit": pids_limit,
        "network_rx_bytes": network_rx_bytes,
        "network_tx_bytes": network_tx_bytes,
    }


class ControllerNotFoundError(RuntimeError):
    pass


class ControllerConflictError(RuntimeError):
    pass


class ControllerUnavailableError(RuntimeError):
    pass


def container_name(deployment_id: str | UUID) -> str:
    return f"{config.CONTAINER_NAME_PREFIX}{UUID(str(deployment_id))}"


def network_alias(deployment_id: str | UUID) -> str:
    return f"{config.NETWORK_ALIAS_PREFIX}{UUID(str(deployment_id))}"


def build_container_config(
    deployment_id: str,
    model_name: str,
    model_version: int,
    resource_profile: str = "standard",
) -> dict[str, Any]:
    deployment_uuid = str(UUID(deployment_id))
    limits = config.RESOURCE_PROFILES.get(resource_profile)
    if limits is None:
        raise ControllerConflictError("Unknown serving resource profile.")

    return {
        "Image": config.MODEL_SERVING_IMAGE,
        "Env": [
            f"MODEL_NAME={model_name}",
            f"MODEL_VERSION={model_version}",
            f"MLFLOW_TRACKING_URI={config.MLFLOW_TRACKING_URI}",
            "MLFLOW_ALLOW_MODEL_CODE_EXECUTION=true",
            "TMPDIR=/tmp",
            "XDG_CACHE_HOME=/tmp/.cache",
        ],
        "Labels": {
            "com.modelops.managed": "true",
            "com.modelops.role": "model-serving",
            "com.modelops.deployment_id": deployment_uuid,
            "com.modelops.model_name": model_name,
            "com.modelops.model_version": str(model_version),
            "com.modelops.resource_profile": resource_profile,
        },
        "HostConfig": {
            "NetworkMode": config.MODEL_SERVING_NETWORK,
            "Memory": limits["memory_bytes"],
            "MemorySwap": limits["memory_bytes"],
            "NanoCpus": limits["cpu_nanos"],
            "PidsLimit": limits["pids_limit"],
            "ReadonlyRootfs": True,
            "CapDrop": ["ALL"],
            "SecurityOpt": ["no-new-privileges:true"],
            "Tmpfs": {
                "/tmp": "rw,noexec,nosuid,size=64m",
            },
            "RestartPolicy": {
                "Name": "unless-stopped",
            },
            "LogConfig": {
                "Type": "json-file",
                "Config": {
                    "max-size": "10m",
                    "max-file": "3",
                },
            },
        },
        "NetworkingConfig": {
            "EndpointsConfig": {
                config.MODEL_SERVING_NETWORK: {
                    "Aliases": [network_alias(deployment_uuid)],
                },
            },
        },
    }


def _labels(inspect: dict[str, Any]) -> dict[str, str]:
    return (
        inspect.get("Config", {}).get("Labels")
        or {}
    )


def _verify_ownership(inspect: dict[str, Any], deployment_id: str) -> None:
    labels = _labels(inspect)
    if (
        labels.get("com.modelops.managed") != "true"
        or labels.get("com.modelops.role") != "model-serving"
        or labels.get("com.modelops.deployment_id") != deployment_id
    ):
        # Do not reveal or modify an unrelated host container.
        raise ControllerNotFoundError("Managed serving container not found.")


def serialize_container(
    inspect: dict[str, Any],
    deployment_id: str,
) -> dict[str, Any]:
    config_data = inspect.get("Config", {})
    state_data = inspect.get("State", {})
    health_data = state_data.get("Health") or {}
    labels = _labels(inspect)
    host_config = inspect.get("HostConfig", {}) or {}
    resource_profile = labels.get(
        "com.modelops.resource_profile",
        "standard",
    )
    profile_defaults = config.RESOURCE_PROFILES.get(
        resource_profile,
        config.RESOURCE_PROFILES["standard"],
    )

    state = str(state_data.get("Status") or "unknown")
    health = health_data.get("Status")

    return {
        "deployment_id": deployment_id,
        "container_name": container_name(deployment_id),
        "container_id": str(inspect.get("Id") or ""),
        "image": str(config_data.get("Image") or ""),
        "model_name": labels.get("com.modelops.model_name", ""),
        "model_version": labels.get("com.modelops.model_version", ""),
        "state": state,
        "health": health,
        "ready": state == "running" and health == "healthy",
        "exit_code": state_data.get("ExitCode"),
        "created_at": inspect.get("Created"),
        "started_at": state_data.get("StartedAt"),
        "endpoint": f"http://{network_alias(deployment_id)}:8000",
        "resource_profile": resource_profile,
        "memory_limit_bytes": int(
            host_config.get("Memory") or profile_defaults["memory_bytes"]
        ),
        "cpu_limit_nanos": int(
            host_config.get("NanoCpus") or profile_defaults["cpu_nanos"]
        ),
        "pids_limit": int(
            host_config.get("PidsLimit") or profile_defaults["pids_limit"]
        ),
    }


async def _inspect_owned(
    engine: DockerEngineClient,
    deployment_id: str,
) -> dict[str, Any]:
    name = container_name(deployment_id)
    try:
        inspect = await engine.inspect_container(name)
    except DockerEngineError as exc:
        if exc.status_code == 404:
            raise ControllerNotFoundError("Managed serving container not found.") from exc
        raise ControllerUnavailableError(str(exc)) from exc

    _verify_ownership(inspect, deployment_id)
    return inspect


async def create_container(
    engine: DockerEngineClient,
    deployment_id: UUID,
    model_name: str,
    model_version: int,
    resource_profile: str = "standard",
) -> dict[str, Any]:
    deployment_id_text = str(deployment_id)
    name = container_name(deployment_id_text)

    try:
        existing = await engine.inspect_container(name)
    except DockerEngineError as exc:
        if exc.status_code != 404:
            raise ControllerUnavailableError(str(exc)) from exc
        existing = None

    if existing is not None:
        _verify_ownership(existing, deployment_id_text)
        labels = _labels(existing)
        if (
            labels.get("com.modelops.model_name") != model_name
            or labels.get("com.modelops.model_version") != str(model_version)
            or labels.get("com.modelops.resource_profile", "standard") != resource_profile
        ):
            raise ControllerConflictError(
                "A managed container already exists for this deployment with a different model version or resource profile."
            )
        return serialize_container(existing, deployment_id_text)

    payload = build_container_config(
        deployment_id_text,
        model_name,
        model_version,
        resource_profile,
    )
    try:
        await engine.create_container(name, payload)
        inspect = await engine.inspect_container(name)
    except DockerEngineError as exc:
        # Handle a concurrent, idempotent create request by inspecting the
        # name and then validating its ownership and model identity.
        if exc.status_code == 409:
            try:
                inspect = await engine.inspect_container(name)
            except DockerEngineError as inspect_exc:
                raise ControllerConflictError(str(exc)) from inspect_exc
        else:
            raise ControllerUnavailableError(str(exc)) from exc

    _verify_ownership(inspect, deployment_id_text)
    labels = _labels(inspect)
    if (
        labels.get("com.modelops.model_name") != model_name
        or labels.get("com.modelops.model_version") != str(model_version)
        or labels.get("com.modelops.resource_profile", "standard") != resource_profile
    ):
        raise ControllerConflictError("Container model identity does not match the request.")

    return serialize_container(inspect, deployment_id_text)


async def get_container(
    engine: DockerEngineClient,
    deployment_id: UUID,
) -> dict[str, Any]:
    text_id = str(deployment_id)
    inspect = await _inspect_owned(engine, text_id)
    return serialize_container(inspect, text_id)


async def list_containers(
    engine: DockerEngineClient,
) -> list[dict[str, Any]]:
    try:
        rows = await engine.list_containers()
    except DockerEngineError as exc:
        raise ControllerUnavailableError(str(exc)) from exc

    result: list[dict[str, Any]] = []
    for row in rows:
        labels = row.get("Labels") or {}
        deployment_id = labels.get("com.modelops.deployment_id")
        if not deployment_id:
            continue
        try:
            deployment_uuid = str(UUID(deployment_id))
            inspect = await _inspect_owned(engine, deployment_uuid)
        except (ValueError, ControllerNotFoundError):
            continue
        result.append(serialize_container(inspect, deployment_uuid))
    return result


async def start_container(
    engine: DockerEngineClient,
    deployment_id: UUID,
) -> dict[str, Any]:
    text_id = str(deployment_id)
    inspect = await _inspect_owned(engine, text_id)
    state = inspect.get("State", {}).get("Status")
    if state != "running":
        try:
            await engine.start_container(container_name(text_id))
        except DockerEngineError as exc:
            if exc.status_code != 304:
                raise ControllerUnavailableError(str(exc)) from exc
    return await get_container(engine, deployment_id)


async def stop_container(
    engine: DockerEngineClient,
    deployment_id: UUID,
) -> dict[str, Any]:
    text_id = str(deployment_id)
    inspect = await _inspect_owned(engine, text_id)
    if inspect.get("State", {}).get("Status") == "running":
        try:
            await engine.stop_container(
                container_name(text_id),
                config.CONTAINER_STOP_TIMEOUT,
            )
        except DockerEngineError as exc:
            if exc.status_code != 304:
                raise ControllerUnavailableError(str(exc)) from exc
    return await get_container(engine, deployment_id)


async def restart_container(
    engine: DockerEngineClient,
    deployment_id: UUID,
) -> dict[str, Any]:
    text_id = str(deployment_id)
    inspect = await _inspect_owned(engine, text_id)
    state = inspect.get("State", {}).get("Status")
    try:
        if state == "running":
            await engine.restart_container(
                container_name(text_id),
                config.CONTAINER_STOP_TIMEOUT,
            )
        else:
            await engine.start_container(container_name(text_id))
    except DockerEngineError as exc:
        if exc.status_code != 304:
            raise ControllerUnavailableError(str(exc)) from exc
    return await get_container(engine, deployment_id)


async def delete_container(
    engine: DockerEngineClient,
    deployment_id: UUID,
) -> None:
    text_id = str(deployment_id)
    inspect = await _inspect_owned(engine, text_id)
    state = inspect.get("State", {}).get("Status")
    if state == "running":
        raise ControllerConflictError("Stop the serving container before deleting it.")
    try:
        await engine.remove_container(container_name(text_id))
    except DockerEngineError as exc:
        if exc.status_code != 404:
            raise ControllerUnavailableError(str(exc)) from exc


async def get_container_metrics(
    engine: DockerEngineClient,
    deployment_id: UUID,
) -> dict[str, Any]:
    deployment_id_text = str(deployment_id)

    inspect = await _inspect_owned(
        engine,
        deployment_id_text,
    )

    state = (
        inspect.get("State", {}).get("Status")
        or "unknown"
    )
    container = serialize_container(
        inspect,
        deployment_id_text,
    )

    runtime_metadata = {
        "container_name": container["container_name"],
        "container_id": container["container_id"],
        "image": container["image"],
        "container_created_at": container.get("created_at"),
        "container_started_at": container.get("started_at"),
        "container_exit_code": container.get("exit_code"),
        "cpu_limit_nanos": container["cpu_limit_nanos"],
    }

    if state != "running":
        # A stopped container has no meaningful current CPU snapshot.
        # Preserve its configured allocation information.
        return {
            "deployment_id": deployment_id_text,
            "available": False,
            "sampled_at": None,
            "runtime_state": state,
            "health": container.get("health"),
            "ready": False,
            "resource_profile": container["resource_profile"],
            "cpu_percent": None,
            "memory_usage_bytes": None,
            "memory_limit_bytes": container["memory_limit_bytes"],
            "memory_percent": None,
            "pids_current": None,
            "pids_limit": container["pids_limit"],
            "network_rx_bytes": None,
            "network_tx_bytes": None,
            **runtime_metadata,
        }

    try:
        stats = await engine.get_container_stats(
            container_name(deployment_id_text),
        )
    except DockerEngineError as exc:
        if exc.status_code == 404:
            raise ControllerNotFoundError(
                "Managed serving container not found."
            ) from exc

        raise ControllerUnavailableError(str(exc)) from exc

    metrics = calculate_container_metrics(
        stats=stats,
        inspect=inspect,
        deployment_id=deployment_id_text,
    )

    return {
        **metrics,
        **runtime_metadata,
    }


async def get_container_logs(
    engine: DockerEngineClient,
    deployment_id: UUID,
    tail: int = 200,
) -> dict[str, Any]:
    deployment_id_text = str(deployment_id)

    if not 1 <= tail <= MAX_LOG_TAIL:
        raise ControllerConflictError(
            "Log tail must be between 1 and 500."
        )

    # Verify that the requested container is owned by ModelOps first.
    await _inspect_owned(
        engine,
        deployment_id_text,
    )

    try:
        raw = await engine.get_container_logs(
            container_name(deployment_id_text),
            tail=tail,
        )
    except DockerEngineError as exc:
        if exc.status_code == 404:
            raise ControllerNotFoundError(
                "Managed serving container not found."
            ) from exc

        raise ControllerUnavailableError(str(exc)) from exc

    logs = decode_docker_log_stream(raw)

    encoded_logs = logs.encode("utf-8")
    truncated = len(encoded_logs) > MAX_LOG_RESPONSE_BYTES

    if truncated:
        logs = encoded_logs[-MAX_LOG_RESPONSE_BYTES:].decode(
            "utf-8",
            errors="replace",
        )

    return {
        "deployment_id": deployment_id_text,
        "available": True,
        "tail": tail,
        "logs": logs,
        "truncated": truncated,
        "retrieved_at": datetime.now(timezone.utc).isoformat(),
    }