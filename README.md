# ModelOps

### Local-first Machine Learning Operations Platform

ModelOps is an open-source, local-first MLOps platform designed to
manage the machine learning lifecycle through a unified workspace.

It provides a connected environment for dataset management,
preprocessing, model experimentation, model registration, containerized
deployment, inference and production monitoring.

The platform uses a locally running backend and Docker-based
infrastructure while providing a modern React frontend for interacting
with the complete ML lifecycle.

---

## Overview

ModelOps aims to simplify the end-to-end machine learning workflow:

1. Upload and inspect datasets.
2. Profile data and identify quality issues.
3. Configure preprocessing pipelines.
4. Train and compare machine learning models.
5. Track experiments using MLflow.
6. Register and version trained models.
7. Deploy models in isolated Docker containers.
8. Test model predictions.
9. Monitor serving resources and model behaviour.

The frontend communicates with a local ModelOps runtime.
The runtime manages datasets, experiments, model artifacts and
deployment resources.

## Architecture

```mermaid
flowchart TD
    A[React Frontend] -->|Authenticated API Requests| B[FastAPI Runtime]

    B --> C[PostgreSQL]
    B --> D[MLflow]
    B --> E[RabbitMQ]
    B --> F[Dataset Storage]

    E --> G[Celery Worker]
    G --> D
    G --> C

    D --> H[RustFS Object Storage]

    B --> I[Serving Controller]
    I --> J[Docker API Guard]
    J --> K[Model Serving Containers]

    K --> B
    B --> L[Monitoring and Telemetry]