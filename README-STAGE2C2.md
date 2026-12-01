# ModelOps Stage 2C.2 — Serving Controller and Docker API Guard

This bundle adds two internal services:

- `serving-controller`: authenticated lifecycle API used by the ModelOps backend in Stage 2C.3.
- `docker-api-guard`: a narrow Docker Engine API proxy. Only this process mounts `/var/run/docker.sock`; the controller and backend do not.

The guard only allows Docker version/ping, ModelOps-labelled container listing, create, inspect, start, stop, restart, and non-forced removal of containers named `modelops-serving-<deployment UUID>`. It rejects logs, exec, attach, archive, export, stats, prune, image, volume, network, and other Docker API routes. Container creation is additionally checked for the fixed serving image, exact MLflow URL, labels, no host mounts, no privileged mode, dropped Linux capabilities, read-only root filesystem, memory/CPU/PID limits, and the dedicated serving network.

## Apply

1. Copy the `serving-controller` and `docker-guard` directories into the repository root.
2. Copy `.github/workflows/serving-controller-ci.yml` into `.github/workflows/`.
3. Apply the three Compose network changes and add the two new services as described in the accompanying instructions.
4. Add `SERVING_CONTROLLER_TOKEN` and `MODEL_SERVING_IMAGE` to your local `.env`. Generate a token with:

   `py -3.13 -c "import secrets; print(secrets.token_urlsafe(48))"`

5. Build the serving image before starting the new services:

   `docker build -f serving\\Dockerfile -t modelops-serving:0.1.0 .`

The controller API is internal-only and has no published host port. Do not publish the Docker API guard port or attach the backend to `docker-access`.

## Controller API

All `/v1/*` routes require `X-ModelOps-Controller-Token`.

- `POST /v1/deployments` — create a stopped serving container, idempotent for the same deployment/model/version.
- `GET /v1/deployments` — list ModelOps serving containers.
- `GET /v1/deployments/{deployment_id}` — inspect container state and health.
- `POST /v1/deployments/{deployment_id}/start`
- `POST /v1/deployments/{deployment_id}/stop`
- `POST /v1/deployments/{deployment_id}/restart`
- `DELETE /v1/deployments/{deployment_id}` — only when stopped.

The controller does not yet update deployment rows or route inference requests. That is Stage 2C.3.


## Compose changes

Use the following edits in the existing root `docker-compose.yml`:

### 1. Add network membership to `mlflow`

Add this at the service level under `mlflow` (same indentation as `environment`, `ports`, and `healthcheck`):

```yaml
    networks:
      - default
      - modelops-serving
```

### 2. Add network membership to `api`

Add this at the service level under `api`:

```yaml
    networks:
      - default
      - modelops-control
      - modelops-serving
```

### 3. Add the two controller services

Add these service definitions under `services:` (for example, before `worker`):

```yaml
  docker-api-guard:
    build:
      context: ./docker-guard
      dockerfile: Dockerfile
    container_name: modelops-docker-api-guard
    restart: unless-stopped
    environment:
      DOCKER_SOCKET_PATH: /var/run/docker.sock
      MODEL_SERVING_IMAGE: ${MODEL_SERVING_IMAGE:-modelops-serving:0.1.0}
      MODEL_SERVING_NETWORK: modelops-serving
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    networks:
      - docker-access
    read_only: true
    tmpfs:
      - /tmp:size=16m,noexec,nosuid
    security_opt:
      - no-new-privileges:true
    healthcheck:
      test:
        - CMD
        - python
        - -c
        - "import urllib.request; urllib.request.urlopen('http://127.0.0.1:2375/health/live', timeout=3)"
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 10s

  serving-controller:
    build:
      context: ./serving-controller
      dockerfile: Dockerfile
    container_name: modelops-serving-controller
    restart: unless-stopped
    depends_on:
      docker-api-guard:
        condition: service_healthy
    environment:
      DOCKER_API_URL: http://docker-api-guard:2375
      MODEL_SERVING_IMAGE: ${MODEL_SERVING_IMAGE:-modelops-serving:0.1.0}
      MODEL_SERVING_NETWORK: modelops-serving
      MLFLOW_TRACKING_URI: http://mlflow:5000
      SERVING_CONTROLLER_TOKEN: ${SERVING_CONTROLLER_TOKEN:?Set SERVING_CONTROLLER_TOKEN in your .env file}
    networks:
      - modelops-control
      - docker-access
    read_only: true
    tmpfs:
      - /tmp:size=16m,noexec,nosuid
    security_opt:
      - no-new-privileges:true
    healthcheck:
      test:
        - CMD
        - python
        - -c
        - "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8100/health/ready', timeout=3)"
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 15s
```

### 4. Add named internal networks at the root level

Add this as a top-level section beside `services:` and `volumes:`:

```yaml
networks:
  modelops-control:
    name: modelops-control
    internal: true
  docker-access:
    name: modelops-docker-access
    internal: true
  modelops-serving:
    name: modelops-serving
    internal: true
```

Keep the existing `volumes:` section unchanged. Do not attach `api` to `docker-access`, do not publish port `2375`, and do not mount the Docker socket into `api` or `serving-controller`.

### 5. Add to both `.env` and `.env.example`

```env
MODEL_SERVING_IMAGE=modelops-serving:0.1.0
SERVING_CONTROLLER_TOKEN=replace-this-with-a-random-secret
```

Generate the real token in Windows CMD:

```cmd
py -3.13 -c "import secrets; print(secrets.token_urlsafe(48))"
```

Copy the generated value into `.env`. Do not commit the real `.env` or token.

## Local validation commands (Windows CMD)

From the repository root, after copying the two new folders and applying the Compose edits:

```cmd
py -3.13 -c "import secrets; print(secrets.token_urlsafe(48))"
```

Copy the generated token into `.env`, then build the existing serving image:

```cmd
docker build -f serving\Dockerfile -t modelops-serving:0.1.0 .
```

Start or recreate only the services whose networking/configuration changed:

```cmd
docker compose up -d --build mlflow api docker-api-guard serving-controller
```

Check readiness:

```cmd
docker compose ps
curl.exe http://127.0.0.1:8000/api/v1/health
```

The controller deliberately has no published host port. To inspect its health from the Docker network:

```cmd
docker compose exec api python -c "import urllib.request; print(urllib.request.urlopen('http://serving-controller:8100/health/ready').read().decode())"
```

The Docker API guard is likewise not published. Do not expose either internal port to the host or internet.

The controller lifecycle API is intentionally not wired into the deployment database in this stage. Stage 2C.3 will replace the existing in-process runtime calls with these controller operations and preserve the current authenticated deployment endpoints and inference telemetry behavior.
