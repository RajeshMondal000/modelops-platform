from typing import Any
from uuid import UUID

from app import config
from app.docker_engine import DockerEngineClient, DockerEngineError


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
