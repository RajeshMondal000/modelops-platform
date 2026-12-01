import os


DOCKER_API_URL = os.getenv(
    "DOCKER_API_URL",
    "http://docker-api-guard:2375",
).rstrip("/")

MODEL_SERVING_IMAGE = os.getenv(
    "MODEL_SERVING_IMAGE",
    "modelops-serving:0.1.0",
)

MODEL_SERVING_NETWORK = os.getenv(
    "MODEL_SERVING_NETWORK",
    "modelops-serving",
)

MLFLOW_TRACKING_URI = os.getenv(
    "MLFLOW_TRACKING_URI",
    "http://mlflow:5000",
)

SERVING_CONTROLLER_TOKEN = os.getenv(
    "SERVING_CONTROLLER_TOKEN",
    "",
)

# Initial local-runtime defaults. Stage 2C.4 will make these configurable
# per deployment through validated resource profiles.
CONTAINER_MEMORY_BYTES = 1024 * 1024 * 1024
CONTAINER_CPU_NANOS = 1_000_000_000
CONTAINER_PIDS_LIMIT = 128
CONTAINER_STOP_TIMEOUT = 10

CONTAINER_NAME_PREFIX = "modelops-serving-"
NETWORK_ALIAS_PREFIX = "deployment-"
