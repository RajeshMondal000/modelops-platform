
import pytest

from collections.abc import Iterator

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.auth.dependencies import auth_manager
from app.core.config import settings
from app.db.base import Base
from app.db.session import get_db
from app.main import app
from app.models.dataset import Dataset  # noqa: F401
from app.models.deployment import Deployment  # noqa: F401
from app.services.deployment_runtime import deployment_runtime

@pytest.fixture
def runtime_client(
    monkeypatch,
    tmp_path,
) -> Iterator[tuple[TestClient, str]]:

    generated_code: dict[str, str] = {}

    original_start = auth_manager.start

    def capture_pairing_code() -> str:
        code = original_start()
        generated_code["value"] = code
        return code

    monkeypatch.setattr(
        auth_manager,
        "start",
        capture_pairing_code,
    )

    # Isolated in-memory database for API tests.
    test_engine = create_engine(
        "sqlite+pysqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    TestingSessionLocal = sessionmaker(
        bind=test_engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    monkeypatch.setattr(
        "app.main.SessionLocal",
        TestingSessionLocal,
    )

    deployment_runtime.clear()

    # API tests must not contact the real serving controller.
    # Individual runtime tests can override these methods.
    monkeypatch.setattr(
        deployment_runtime,
        "deactivate",
        lambda deployment_id: False,
    )

    monkeypatch.setattr(
        deployment_runtime,
        "remove",
        lambda deployment_id: False,
    )

    Base.metadata.create_all(bind=test_engine)

    def override_get_db():

        db = TestingSessionLocal()

        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    # Do not write test datasets into the actual workspace.
    monkeypatch.setattr(
        settings,
        "dataset_storage_path",
        tmp_path / "datasets",
    )

    try:

        with TestClient(app) as client:
            yield client, generated_code["value"]

    finally:

        app.dependency_overrides.pop(get_db, None)

        Base.metadata.drop_all(bind=test_engine)
        test_engine.dispose()
        deployment_runtime.clear()


@pytest.fixture
def allowed_origin() -> str:
    return settings.allowed_origins[0]
