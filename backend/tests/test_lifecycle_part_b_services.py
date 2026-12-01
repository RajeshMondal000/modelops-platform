from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from sqlalchemy import create_engine, select, func
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.base import Base

from app.models.inference_batch import InferenceBatch
from app.models.monitoring_report import MonitoringReport

from app.services.registry_service import (
    RegistryConflictError,
    archive_registered_model_version,
    restore_registered_model_version,
    delete_registered_model_version,
)

from app.services.drift_service import (
    delete_monitoring_report,
    delete_monitoring_reports_for_version,
)

from app.services.monitoring_service import (
    get_inference_telemetry_summary,
    delete_inference_telemetry_for_version,
)


@pytest.fixture
def db_session():

    engine = create_engine(
        "sqlite+pysqlite://",
        connect_args={
            "check_same_thread": False,
        },
        poolclass=StaticPool,
    )

    Base.metadata.create_all(
        bind=engine
    )

    TestingSessionLocal = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )

    db = TestingSessionLocal()

    try:
        yield db

    finally:
        db.close()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


class FakeRegistryClient:

    def __init__(
        self,
        tags=None,
        aliases=None,
    ):

        self.tags = dict(tags or {})
        self.aliases = dict(aliases or {})
        self.deleted_versions = []

        self.registered_model = SimpleNamespace(
            aliases=self.aliases,
        )

    def get_registered_model(self, name):

        return self.registered_model

    def get_model_version(self, name, version):

        return SimpleNamespace(
            name=name,
            version=str(version),
            status="READY",
            source="models:/test-model/1",
            run_id="mlflow-run-123",
            description=None,
            tags=self.tags,
            aliases=[],
            creation_timestamp=123,
            last_updated_timestamp=123,
        )

    def set_model_version_tag(
        self,
        name,
        version,
        key,
        value,
    ):

        self.tags[key] = value

    def delete_model_version(
        self,
        name,
        version,
    ):

        self.deleted_versions.append(
            (name, str(version))
        )


def make_monitoring_report(
    report_id,
    model_name="test-model",
    model_version="1",
):

    now = datetime.now(timezone.utc)

    return MonitoringReport(
        id=report_id,
        model_name=model_name,
        model_version=model_version,
        lookback_days=7,
        reference_rows=100,
        current_rows=100,
        total_columns=3,
        drifted_columns_count=0,
        drift_share=0.0,
        drift_detected=False,
        prediction_drift_detected=False,
        drifted_columns=[],
        column_results={},
        report_data={},
        window_start=now - timedelta(days=7),
        window_end=now,
        generated_at=now,
    )


def make_inference_batch(
    batch_id,
    model_name="test-model",
    model_version="1",
):

    return InferenceBatch(
        id=batch_id,
        model_name=model_name,
        model_version=model_version,
        alias=None,
        task_type="classification",
        target_column="target",
        feature_columns=["feature"],
        feature_rows=[[1.0]],
        prediction_results=[
            {
                "prediction": 0,
                "probabilities": {
                    "0": 0.9,
                    "1": 0.1,
                },
            }
        ],
        row_count=1,
        latency_ms=10.0,
        created_at=datetime.now(timezone.utc),
    )


def test_archive_rejects_version_with_alias(
    monkeypatch,
):

    fake_client = FakeRegistryClient(
        aliases={
            "champion": "1",
        },
    )

    monkeypatch.setattr(
        "app.services.registry_service.get_mlflow_client",
        lambda: fake_client,
    )

    with pytest.raises(
        RegistryConflictError,
        match="Remove these aliases",
    ):

        archive_registered_model_version(
            model_name="test-model",
            version=1,
        )


def test_archive_and_restore_update_lifecycle_tags(
    monkeypatch,
):

    fake_client = FakeRegistryClient()

    monkeypatch.setattr(
        "app.services.registry_service.get_mlflow_client",
        lambda: fake_client,
    )

    archived = archive_registered_model_version(
        model_name="test-model",
        version=1,
    )

    assert archived["tags"]["modelops.lifecycle_status"] == "archived"
    assert "modelops.archived_at" in archived["tags"]

    restored = restore_registered_model_version(
        model_name="test-model",
        version=1,
    )

    assert restored["tags"]["modelops.lifecycle_status"] == "active"
    assert "modelops.restored_at" in restored["tags"]


@pytest.mark.parametrize(
    "dependency",
    [
        "monitoring_report",
        "inference_batch",
    ],
)
def test_permanent_model_version_delete_respects_dependencies(
    db_session,
    monkeypatch,
    dependency,
):

    fake_client = FakeRegistryClient(
        tags={
            "modelops.lifecycle_status": "archived",
        },
    )

    monkeypatch.setattr(
        "app.services.registry_service.get_mlflow_client",
        lambda: fake_client,
    )

    if dependency == "monitoring_report":

        db_session.add(
            make_monitoring_report("report-1")
        )

    else:

        db_session.add(
            make_inference_batch("batch-1")
        )

    db_session.commit()

    with pytest.raises(
        RegistryConflictError,
    ):

        delete_registered_model_version(
            db=db_session,
            model_name="test-model",
            version=1,
        )

    assert fake_client.deleted_versions == []


def test_permanent_model_version_delete_succeeds_after_dependencies_clear(
    db_session,
    monkeypatch,
):

    fake_client = FakeRegistryClient(
        tags={
            "modelops.lifecycle_status": "archived",
        },
    )

    monkeypatch.setattr(
        "app.services.registry_service.get_mlflow_client",
        lambda: fake_client,
    )

    db_session.add(
        make_monitoring_report("report-1")
    )

    db_session.add(
        make_inference_batch("batch-1")
    )

    db_session.commit()

    # Clear the actual monitoring and telemetry records first.
    delete_monitoring_reports_for_version(
        db=db_session,
        model_name="test-model",
        version=1,
    )

    delete_inference_telemetry_for_version(
        db=db_session,
        model_name="test-model",
        version=1,
    )

    result = delete_registered_model_version(
        db=db_session,
        model_name="test-model",
        version=1,
    )

    assert result["success"] is True

    assert fake_client.deleted_versions == [
        ("test-model", "1"),
    ]


def test_monitoring_report_deletion_changes_database(
    db_session,
):

    db_session.add_all([
        make_monitoring_report("report-1"),
        make_monitoring_report("report-2"),
        make_monitoring_report(
            "report-other-version",
            model_version="2",
        ),
    ])

    db_session.commit()

    result = delete_monitoring_report(
        db=db_session,
        report_id="report-1",
    )

    assert result["success"] is True

    remaining = db_session.scalar(
        select(func.count())
        .select_from(MonitoringReport)
    )

    assert remaining == 2

    cleared = delete_monitoring_reports_for_version(
        db=db_session,
        model_name="test-model",
        version=1,
    )

    assert cleared["deleted_reports"] == 1

    remaining_target = db_session.scalar(
        select(func.count())
        .select_from(MonitoringReport)
        .where(
            MonitoringReport.model_name == "test-model",
            MonitoringReport.model_version == "1",
        )
    )

    assert remaining_target == 0


def test_telemetry_summary_and_cleanup_change_database(
    db_session,
):

    db_session.add_all([
        make_inference_batch("batch-1"),
        make_inference_batch("batch-2"),
        make_inference_batch(
            "batch-other-version",
            model_version="2",
        ),
    ])

    db_session.commit()

    summary = get_inference_telemetry_summary(
        db=db_session,
        model_name="test-model",
        version=1,
    )

    assert summary["batch_count"] == 2
    assert summary["record_count"] == 2

    result = delete_inference_telemetry_for_version(
        db=db_session,
        model_name="test-model",
        version=1,
    )

    assert result["deleted_batches"] == 2
    assert result["deleted_records"] == 2

    remaining = db_session.scalar(
        select(func.count())
        .select_from(InferenceBatch)
    )

    # Version 2 telemetry must remain untouched.
    assert remaining == 1