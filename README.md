# ModelOps

**End-to-end Machine Learning Operations platform.**
## Live app:** <https://modelops-platform-web.rjmn.workers.dev>  

> ModelOps brings dataset management, preprocessing, model experimentation, model registration, containerized deployment, inference, and production monitoring into one workspace. The web interface can be hosted separately, while the execution runtime and ML infrastructure remain on the user's machine.


## What ModelOps provides

### Dataset management and profiling

- Upload and manage CSV datasets.
- Preview dataset records and inspect inferred column information.
- Profile columns with missing-value, uniqueness, type, and distribution summaries.
- Track dataset metadata and the files stored by the local runtime.
- Configure the maximum accepted dataset size through environment settings (100 MB by default).

### Data preprocessing and lineage

- Select a target column and choose a classification or regression task.
- Assign numeric, categorical, and ignored feature columns.
- Remove duplicate records and rows with missing target values.
- Configure numeric imputation (`mean`, `median`, or a constant value) and categorical imputation (`most_frequent` or a constant value).
- Apply `standard`, `minmax`, or `robust` scaling, or disable scaling.
- One-hot encode categorical features, with a configurable maximum category count.
- Split the dataset into training and test sets with a configurable test size and random seed.
- Save the fitted preprocessing pipeline as a versioned, checksum-validated artifact and reuse it to transform later datasets.

Preprocessing is fitted on the training split and then applied to the test split. This avoids fitting transformations on held-out test data.

### Model experimentation and training

Training jobs are submitted to the Celery worker and executed asynchronously. Candidate estimators are evaluated with cross-validation, the selected model is evaluated on the held-out test split, and experiment metadata, parameters, metrics, and model artifacts are logged to MLflow.

Supported estimators:

| Task | Available estimators |
|---|---|
| Classification | Logistic Regression, Decision Tree, Random Forest, Extra Trees |
| Regression | Linear Regression, Decision Tree, Random Forest, Extra Trees |

Supported selection and evaluation metrics:

| Task | Metrics |
|---|---|
| Classification | Accuracy, weighted precision, weighted recall, weighted F1 |
| Regression | MAE, RMSE, R² |

Cross-validation supports 2–5 folds (3 by default). The training configuration also includes a random seed and a model-selection metric.

### Model registry and version management

- Register trained models in the MLflow Model Registry.
- Inspect registered models and their versions.
- Assign or remove aliases (including a `champion` alias used by the inference flow when selected).
- Archive and restore model versions.
- Delete model versions and empty registered models where allowed.

### Inference and telemetry

- Run predictions against a registered model version or alias.
- Reuse the exact saved preprocessing artifact from training so incoming feature data follows the same transformation pipeline.
- Record prediction batches, row counts, and request latency for monitoring.
- Inspect or clear telemetry associated with a model version.

### Containerized model deployments

- Create deployments from registered model versions.
- Start, stop, restart, and delete managed deployments.
- Check deployment readiness and health.
- View container logs and live resource metrics.
- Send prediction requests to a deployed model.
- Recover deployment runtime state when the API starts.

Serving containers use one of three resource profiles:

| Profile | Memory limit | CPU limit | Process limit |
|---|---:|---:|---:|
| `small` | 512 MiB | 0.5 CPU | 64 PIDs |
| `standard` | 1 GiB | 1 CPU | 128 PIDs |
| `large` | 2 GiB | 2 CPUs | 256 PIDs |

The serving application is a separate container image. Build it once before creating the first deployment; the quick-start instructions below include this step.

### Model monitoring and drift detection

- Create a reference baseline for a registered model version.
- Analyze recent inference data against the reference data.
- Produce and inspect drift reports, including feature-level and prediction-drift information.
- Retain monitoring reports and inference telemetry according to configurable retention settings.

The drift analysis is implemented with Evidently and includes additional handling for discrete numeric features.

### Read-only preview workspace

The frontend also includes a preview mode with fictional sample datasets, experiments, models, deployments, and monitoring information. It is only to show the features. It does not require Docker or a connected backend and is intended only for exploring the interface; it does not operate on real runtime data.

## Architecture

```mermaid
flowchart TB
    Browser[Browser]
    Frontend[React + TypeScript frontend\nLocal Vite server or Cloudflare Workers]
    API[FastAPI local runtime\n127.0.0.1:8000]

    DB[(PostgreSQL\nmetadata and runtime devices)]
    Uploads[(Docker volume\nCSV datasets and preprocessing artifacts)]
    Broker[RabbitMQ]
    Worker[Celery training worker]
    MLflow[MLflow tracking and registry]
    ObjectStore[(RustFS\nS3-compatible artifact storage)]

    Controller[Serving controller]
    Guard[Docker API guard]
    Docker[Docker Engine]
    Models[Isolated model-serving containers]

    Browser --> Frontend
    Frontend -->|Authenticated requests to local runtime| API
    API --> DB
    API --> Uploads
    API --> Broker
    Broker --> Worker
    Worker --> DB
    Worker --> MLflow
    API --> MLflow
    MLflow --> ObjectStore
    API --> Controller
    Controller --> Guard
    Guard --> Docker
    Docker --> Models
    Models -->|Internal serving network| API
    API -->|Inference telemetry and drift workflows| DB
```

### Runtime components

| Component | Responsibility |
|---|---|
| **Frontend** | React workspace for datasets, lineage, training, registry, deployments, and monitoring. |
| **FastAPI runtime (`api`)** | Authenticated API, dataset operations, preprocessing, training orchestration, registry and inference workflows, monitoring, and deployment management. |
| **PostgreSQL (`postgres`)** | Persistent metadata, workflow records, deployment state, and remembered browser-device credentials. |
| **RabbitMQ (`rabbitmq`)** | Message broker for background jobs. |
| **Celery worker (`worker`)** | Executes queued model-training jobs. |
| **MLflow (`mlflow`)** | Experiment tracking, model artifacts, and model registry. |
| **RustFS (`rustfs`)** | S3-compatible object storage used for MLflow artifacts. |
| **Serving controller (`serving-controller`)** | Internal API for creating and managing deployment containers, health, logs, and resource metrics. |
| **Docker API guard (`docker-api-guard`)** | Restricted Docker Engine API proxy. It is the only ModelOps service that mounts the Docker socket. |
| **Serving image (`serving/`)** | Independent FastAPI application loaded inside each model-serving container. |

The Compose configuration uses dedicated internal Docker networks for the control plane, Docker access, and model serving. The controller and Docker API guard are not published as host-facing services.

## Technology stack

| Area | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4 |
| Frontend tooling | ESLint, Wrangler 4 |
| Backend API | Python 3.13, FastAPI, Pydantic Settings |
| Persistence | PostgreSQL, SQLAlchemy, Psycopg |
| Background jobs | Celery, RabbitMQ |
| ML and preprocessing | NumPy, pandas, SciPy, scikit-learn, joblib |
| Experiment tracking and registry | MLflow 3.18 |
| Monitoring and drift | Evidently |
| Artifact storage | RustFS (S3-compatible) |
| Model serving | FastAPI, MLflow model loading, scikit-learn, skops |
| Runtime isolation | Docker Engine, serving controller, Docker API guard |
| Frontend hosting | Cloudflare Workers static assets (optional) |
| Automation | Docker Compose, GitHub Actions |

## Repository structure

```text
modelops-platform/
├── .github/workflows/          # Frontend, backend, serving and guard CI
├── backend/
│   ├── app/
│   │   ├── api/routes/         # Versioned FastAPI route modules
│   │   ├── auth/               # Runtime authentication and authorization
│   │   ├── core/               # Environment-based settings
│   │   ├── db/                 # SQLAlchemy engine and database setup
│   │   ├── models/             # Persistent database models
│   │   ├── schemas/            # Request and response schemas
│   │   ├── services/           # Dataset, ML, registry, monitoring, deployment logic
│   │   └── tasks/              # Celery app and training tasks
│   ├── tests/                  # Backend API and service tests
│   ├── Dockerfile
│   └── requirements*.txt
├── docker/
│   ├── mlflow/                 # MLflow image definition
│   └── postgres/init/          # MLflow database initialization
├── docker-guard/               # Restricted Docker Engine API proxy
├── frontend/
│   ├── public/                 # Logo and workspace visual assets
│   └── src/
│       ├── components/         # Workspace screens and shared UI
│       └── services/           # API clients for runtime resources
├── serving/                    # Independent model prediction application
├── serving-controller/         # Deployment container lifecycle controller
├── docker-compose.yml          # Main local infrastructure
├── docker-compose.dev.yml      # Compose Watch development overrides
├── .env.example                # Local environment template
├── start-modelops-dev.bat      # Windows development startup helper
└── stop-modelops-dev.bat       # Windows Docker service stop helper
```

## Prerequisites

For the recommended local development setup:

- **Docker Desktop** with the Docker Engine running and Docker Compose support.
- **Node.js 22** and npm for the frontend.
- A modern browser.
- Git to clone the repository.
- Internet access for the initial Docker image and npm package downloads.

Python 3.13 is required when running the Python test suites directly on the host. The normal application runtime uses the provided Docker images, so a host Python installation is not required to start the full stack.

The deployment image is built from the repository's `serving/Dockerfile` and must be available to the local Docker Engine before deploying a model.

## Getting started

### 1. Clone the repository

```bash
git clone https://github.com/RajeshMondal000/modelops-platform.git
cd modelops-platform
```

### 2. Create the environment file

Copy the root environment template:

**Windows Command Prompt**

```cmd
copy .env.example .env
```

**macOS / Linux**

```bash
cp .env.example .env
```

Open `.env` and set a strong, unique value for `SERVING_CONTROLLER_TOKEN`. Replace the example database, RabbitMQ, and RustFS passwords/secrets as appropriate for your environment. Do not commit `.env`.

Keep the development origins in `CORS_ALLOWED_ORIGINS` when using the local Vite frontend:

```env
CORS_ALLOWED_ORIGINS=http://127.0.0.1:5173,http://localhost:5173
```

When using the deployed frontend, add its exact HTTPS origin as another comma-separated entry. Do not add a URL path or trailing slash to an origin.

### 3. Build the model-serving image

Run this command from the **repository root**:

**Windows**

```cmd
docker build -f serving\Dockerfile -t modelops-serving:0.1.0 .
```

**macOS / Linux**

```bash
docker build -f serving/Dockerfile -t modelops-serving:0.1.0 .
```

This image is separate from the Compose services and is used to launch isolated containers for registered models. Rebuild it when the serving application or its dependencies change.

### 4. Start the development environment

#### Windows quick start

From the repository root, run:

```cmd
start-modelops-dev.bat
```

The script checks for `.env` and Docker, installs frontend dependencies with `npm ci` if `frontend/node_modules` is missing, opens the Vite frontend in a separate terminal, and starts the Compose stack with development file watching.

#### Manual startup (all platforms)

Start the Docker infrastructure from the repository root:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --watch
```

In a second terminal, start the frontend:

```bash
cd frontend
npm ci
npm run dev
```

For a detached Compose startup without file watching, use:

```bash
docker compose up -d --build
```

Then run the frontend separately with `npm run dev` as shown above.

### 5. Open the workspace

| Service | Local address |
|---|---|
| ModelOps frontend (Vite) | <http://127.0.0.1:5173> |
| FastAPI health | <http://127.0.0.1:8000/api/v1/health> |
| FastAPI / OpenAPI docs | <http://127.0.0.1:8000/docs> |
| MLflow UI | <http://127.0.0.1:5000> |

### 6. Pair the browser with the local runtime

1. Confirm that the Compose services are healthy:

   ```bash
   docker compose ps
   ```

2. Retrieve the pairing code from the API logs:

   ```bash
   docker compose logs --tail=100 api
   ```

3. Find the `Pairing code:` entry and enter the code in the frontend's **Runtime pairing code** field.
4. Select **Pair Local Runtime**.

The runtime creates a new one-time pairing code whenever the API process starts. The default code lifetime is 10 minutes, and a code can only be used once. If it expires, retrieve the latest code from the API logs; restarting the API also generates a new code.

After a successful pairing, the browser receives a remembered-device credential. A normal **Disconnect runtime** action ends the current access session while retaining the remembered device, so the **Reconnect Remembered Device** action can reconnect without entering another pairing code. **Forget this browser** revokes the remembered device; a new pairing code is then required.

## Connecting the web workspace

The frontend can run locally or you can connect to the frontend already deployed in cloudflare worker. In either case, the API and ML infrastructure remain local.

- In local development, Vite proxies `/api` requests to `http://127.0.0.1:8000`.
- In the deployed frontend, the browser sends API requests to `http://127.0.0.1:8000` on the computer running the browser.
- The frontend hosting provider serves the UI; it does not host the user's datasets, MLflow instance, or model-serving containers.

Consequently, a user opening the public frontend must have their own ModelOps runtime running locally and must pair their browser with it. Add the exact deployed frontend origin to `CORS_ALLOWED_ORIGINS` in the local `.env`, then recreate the API container so the updated setting is loaded:

```bash
docker compose up -d --force-recreate api
```

## Typical ML workflow

1. **Connect runtime** — start the local services and pair the browser.
2. **Upload a dataset** — add a UTF-8 CSV file and inspect its preview and profile.
3. **Prepare data** — choose the target and task type, assign feature roles, configure imputation/scaling/encoding, and create a preprocessing run.
4. **Review lineage** — inspect the source dataset, preprocessing configuration, generated training/test datasets, and saved transformation artifact.
5. **Train candidates** — choose supported estimators, cross-validation folds, and the selection metric. Training runs execute in the background.
6. **Compare results** — review candidate metrics and the selected model in the training workspace and MLflow.
7. **Register a model** — add the trained model to the registry, inspect versions, and manage aliases or archived versions.
8. **Run inference** — predict using a registered model version or alias. The stored preprocessing artifact is applied to raw feature input before prediction.
9. **Create a deployment** — select a registered model version and resource profile, then start its isolated serving container.
10. **Operate and monitor** — inspect deployment health, logs, and resource metrics; submit deployment predictions; create a monitoring baseline and run drift analysis.

## Configuration

All root Compose settings are read from `.env`. The checked-in `.env.example` is the source of truth for the available local variables.

| Variable | Purpose | Default in `.env.example` |
|---|---|---|
| `API_PORT` | Host port for the local FastAPI runtime | `8000` |
| `APP_ENV` | Runtime environment label | `development` |
| `CORS_ALLOWED_ORIGINS` | Comma-separated allowed browser origins | Local Vite origins |
| `POSTGRES_USER` | PostgreSQL username | `modelops` |
| `POSTGRES_PASSWORD` | PostgreSQL password | Example value; replace it |
| `POSTGRES_DB` | Main ModelOps database | `modelops` |
| `POSTGRES_PORT` | Host port for PostgreSQL | `5432` |
| `RABBITMQ_DEFAULT_USER` | RabbitMQ username | `modelops` |
| `RABBITMQ_DEFAULT_PASS` | RabbitMQ password | Example value; replace it |
| `RABBITMQ_DEFAULT_VHOST` | RabbitMQ virtual host | `modelops` |
| `RABBITMQ_MANAGEMENT_PORT` | RabbitMQ management UI port | `15672` |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | RustFS credentials for MLflow artifacts | Example values; replace them |
| `S3_BUCKET` | RustFS bucket used by MLflow | `modelops-mlflow-artifacts` |
| `RUSTFS_API_PORT` | RustFS S3 API host port | `9000` |
| `RUSTFS_CONSOLE_PORT` | RustFS console host port | `9001` |
| `MLFLOW_PORT` | MLflow tracking UI/API host port | `5000` |
| `PAIRING_CODE_TTL_SECONDS` | Pairing-code lifetime | `600` |
| `ACCESS_TOKEN_TTL_SECONDS` | Access-session lifetime | `43200` |
| `MAX_DATASET_SIZE_MB` | Maximum accepted dataset upload size | `100` |
| `MONITORING_RETENTION_DAYS` | Monitoring data retention period | `30` |
| `REMEMBERED_DEVICE_TTL_SECONDS` | Remembered browser-device lifetime | `2592000` |
| `MODEL_SERVING_IMAGE` | Image used for deployment containers | `modelops-serving:0.1.0` |
| `SERVING_CONTROLLER_TOKEN` | Shared token between the API and serving controller | Must be set to a strong secret |
| `SERVING_CONTROLLER_TIMEOUT_SECONDS` | Controller request timeout | `15` |
| `SERVING_READINESS_TIMEOUT_SECONDS` | Maximum wait for a serving container to become ready | `180` |
| `SERVING_READINESS_POLL_INTERVAL_SECONDS` | Interval between readiness checks | `2` |
| `SERVING_PREDICTION_TIMEOUT_SECONDS` | Timeout for deployed-model prediction requests | `120` |

Additional internal connection settings (database URL, MLflow URI, Celery broker URL, controller URL, and dataset volume path) are assembled by Docker Compose for the application containers.

## Local service URLs and ports

The main Compose file binds published host ports to `127.0.0.1`, rather than exposing them on every network interface.

| Service | Host address | Purpose |
|---|---|---|
| FastAPI runtime | `127.0.0.1:8000` | Local API and health endpoint |
| PostgreSQL | `127.0.0.1:5432` | Relational metadata database |
| MLflow | `127.0.0.1:5000` | Experiment tracking and registry UI |
| RabbitMQ management | `127.0.0.1:15672` | Broker administration |
| RustFS S3 API | `127.0.0.1:9000` | MLflow artifact storage API |
| RustFS console | `127.0.0.1:9001` | Object-storage console |
| Serving controller | Internal only | No host port is published |
| Docker API guard | Internal only | No host port is published |
| Model-serving containers | Internal serving network | No host port is published by the controller |

## API overview

The FastAPI application is versioned under `/api/v1`. Interactive OpenAPI documentation is available at `http://127.0.0.1:8000/docs` while the runtime is running.

| Prefix | Purpose | Example operations |
|---|---|---|
| `/api/v1/health` | Runtime health | Check runtime readiness |
| `/api/v1/auth` | Browser pairing and sessions | Pair, refresh, validate session, disconnect |
| `/api/v1/runtime` | Runtime information | Read runtime identity and version |
| `/api/v1/datasets` | Dataset management | Upload, list, preview, profile, delete |
| `/api/v1/preprocessing` | Data preparation | Create preprocessing runs, apply saved pipelines, list runs |
| `/api/v1/training` | Model training | Queue training, inspect runs, delete training history |
| `/api/v1/registry` | Model registry | Register models, list versions, set aliases, archive/restore |
| `/api/v1/inference` | Registered-model inference | Predict and inspect or clear telemetry |
| `/api/v1/monitoring` | Drift monitoring | Create baselines, run analyses, inspect reports |
| `/api/v1/deployments` | Deployment lifecycle | Create, start, stop, restart, inspect, predict, logs and metrics |

Protected runtime operations require a valid browser session. Pairing and refresh operations also validate the request origin against `CORS_ALLOWED_ORIGINS`.


## License

This project is distributed under the [MIT License](LICENSE).
