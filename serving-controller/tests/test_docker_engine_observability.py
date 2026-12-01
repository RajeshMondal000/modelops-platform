import asyncio

import httpx

from app.docker_engine import DockerEngineClient


CONTAINER_NAME = (
    "modelops-serving-12345678-1234-5678-1234-567812345678"
)


def test_observability_requests_use_bounded_docker_api_calls():
    captured = []

    async def run_test():
        async def handler(request: httpx.Request):
            captured.append(request)

            if request.url.path.endswith("/stats"):
                return httpx.Response(
                    200,
                    json={"cpu_stats": {}, "memory_stats": {}},
                )

            if request.url.path.endswith("/logs"):
                return httpx.Response(
                    200,
                    content=b"test container log\n",
                )

            return httpx.Response(404)

        client = DockerEngineClient(
            "http://docker-api-guard:2375",
        )

        client._client = httpx.AsyncClient(
            base_url="http://docker-api-guard:2375",
            transport=httpx.MockTransport(handler),
        )
        client._api_prefix = "/v1.51"

        try:
            stats = await client.get_container_stats(
                CONTAINER_NAME,
            )

            logs = await client.get_container_logs(
                CONTAINER_NAME,
                tail=75,
            )

            return stats, logs

        finally:
            await client.close()

    stats, logs = asyncio.run(run_test())

    assert "cpu_stats" in stats
    assert logs == b"test container log\n"

    stats_request, logs_request = captured

    assert stats_request.url.path.endswith(
        f"/containers/{CONTAINER_NAME}/stats"
    )
    assert stats_request.url.params["stream"] == "false"

    assert logs_request.url.path.endswith(
        f"/containers/{CONTAINER_NAME}/logs"
    )
    assert logs_request.url.params["stdout"] == "1"
    assert logs_request.url.params["stderr"] == "1"
    assert logs_request.url.params["timestamps"] == "1"
    assert logs_request.url.params["tail"] == "75"