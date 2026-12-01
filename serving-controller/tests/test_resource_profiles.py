import pytest

from app import config
from app.service import ControllerConflictError, build_container_config


DEPLOYMENT_ID = "12345678-1234-5678-1234-567812345678"


@pytest.mark.parametrize("profile", ["small", "standard", "large"])
def test_build_container_config_applies_selected_resource_profile(profile):
    payload = build_container_config(
        deployment_id=DEPLOYMENT_ID,
        model_name="demo-model",
        model_version=1,
        resource_profile=profile,
    )

    limits = config.RESOURCE_PROFILES[profile]
    host = payload["HostConfig"]

    assert host["Memory"] == limits["memory_bytes"]
    assert host["MemorySwap"] == limits["memory_bytes"]
    assert host["NanoCpus"] == limits["cpu_nanos"]
    assert host["PidsLimit"] == limits["pids_limit"]
    assert payload["Labels"]["com.modelops.resource_profile"] == profile

    # Every profile must retain the container hardening controls.
    assert host["ReadonlyRootfs"] is True
    assert host["CapDrop"] == ["ALL"]
    assert "no-new-privileges:true" in host["SecurityOpt"]


def test_build_container_config_rejects_unknown_resource_profile():
    with pytest.raises(ControllerConflictError):
        build_container_config(
            deployment_id=DEPLOYMENT_ID,
            model_name="demo-model",
            model_version=1,
            resource_profile="unlimited",
        )