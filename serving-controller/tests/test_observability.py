from app.service import (
    calculate_container_metrics,
    decode_docker_log_stream,
)


DEPLOYMENT_ID = "12345678-1234-5678-1234-567812345678"


def test_calculate_container_metrics():
    memory_mb = 1024 * 1024

    inspect = {
        "State": {
            "Status": "running",
            "Health": {
                "Status": "healthy",
            },
        },
        "Config": {
            "Labels": {
                "com.modelops.resource_profile": "small",
            },
        },
        "HostConfig": {
            "Memory": 512 * memory_mb,
            "PidsLimit": 64,
        },
    }

    stats = {
        "cpu_stats": {
            "cpu_usage": {
                "total_usage": 300,
                "percpu_usage": [150, 150],
            },
            "system_cpu_usage": 2000,
            "online_cpus": 2,
        },
        "precpu_stats": {
            "cpu_usage": {
                "total_usage": 100,
            },
            "system_cpu_usage": 1000,
        },
        "memory_stats": {
            "usage": 80 * memory_mb,
            "limit": 512 * memory_mb,
            "stats": {
                "inactive_file": 16 * memory_mb,
            },
        },
        "pids_stats": {
            "current": 9,
        },
        "networks": {
            "eth0": {
                "rx_bytes": 1024,
                "tx_bytes": 2048,
            },
        },
    }

    result = calculate_container_metrics(
        stats=stats,
        inspect=inspect,
        deployment_id=DEPLOYMENT_ID,
    )

    assert result["deployment_id"] == DEPLOYMENT_ID
    assert result["available"] is True
    assert result["runtime_state"] == "running"
    assert result["health"] == "healthy"
    assert result["ready"] is True

    assert result["resource_profile"] == "small"

    # CPU: (200 / 1000) * 2 CPUs * 100 = 40%.
    assert result["cpu_percent"] == 40.0

    # Working memory: 80 MB - 16 MB cache = 64 MB.
    assert result["memory_usage_bytes"] == 64 * memory_mb
    assert result["memory_limit_bytes"] == 512 * memory_mb
    assert result["memory_percent"] == 12.5

    assert result["pids_current"] == 9
    assert result["pids_limit"] == 64

    assert result["network_rx_bytes"] == 1024
    assert result["network_tx_bytes"] == 2048

    assert result["sampled_at"] is not None


def test_decode_docker_multiplexed_logs():
    stdout = b"stdout message\n"
    stderr = b"stderr message\n"

    def frame(stream_type: int, payload: bytes) -> bytes:
        return (
            bytes([stream_type, 0, 0, 0])
            + len(payload).to_bytes(4, "big")
            + payload
        )

    raw = (
        frame(1, stdout)
        + frame(2, stderr)
    )

    result = decode_docker_log_stream(raw)

    assert result == "stdout message\nstderr message\n"


def test_decode_plain_text_logs_fallback():
    raw = b"plain text log output\n"

    assert decode_docker_log_stream(raw) == (
        "plain text log output\n"
    )