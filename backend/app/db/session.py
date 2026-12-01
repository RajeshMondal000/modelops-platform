
from collections.abc import Generator

from sqlalchemy import create_engine, inspect
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.db.base import Base


connect_args = {}

if settings.database_url.startswith("sqlite"):
    connect_args["check_same_thread"] = False


engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    connect_args=connect_args,
)

SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
    expire_on_commit=False,
)


def initialize_database() -> None:
    from app.models.dataset import Dataset  # noqa: F401
    from app.models.preprocessing_run import PreprocessingRun  # noqa: F401
    from app.models.training_run import TrainingRun  # noqa: F401
    from app.models.inference_batch import InferenceBatch  # noqa: F401
    from app.models.monitoring_report import MonitoringReport  # noqa: F401
    from app.models.runtime_device import (  # noqa: F401
        RuntimeDevice,
        RuntimeRefreshToken,
    )

    from app.models.deployment import Deployment  # noqa: F401

    migrate_deployment_runtime_columns()

    Base.metadata.create_all(bind=engine)



def get_db() -> Generator[Session, None, None]:

    db = SessionLocal()

    try:
        yield db
    finally:
        db.close()


def migrate_deployment_runtime_columns() -> None:
    from app.models.deployment import Deployment

    table = Deployment.__table__

    required_columns = [
        table.c.started_at,
        table.c.last_error,
        table.c.resource_profile,
    ]

    with engine.begin() as connection:
        inspector = inspect(connection)

        if "deployments" not in inspector.get_table_names():
            return

        existing_columns = {
            column["name"]
            for column in inspector.get_columns("deployments")
        }

        # Add missing columns for older database installations.
        for column in required_columns:
            if column.name in existing_columns:
                continue

            if column.name == "resource_profile":
                connection.exec_driver_sql(
                    "ALTER TABLE deployments "
                    "ADD COLUMN resource_profile VARCHAR(16) "
                    "NOT NULL DEFAULT 'standard'"
                )
                continue

            sql_type = column.type.compile(
                dialect=connection.dialect
            )

            connection.exec_driver_sql(
                f"ALTER TABLE deployments "
                f"ADD COLUMN {column.name} {sql_type}"
            )

        # Backfill records created before resource profiles existed.
        connection.exec_driver_sql(
            """
            UPDATE deployments
            SET resource_profile = 'standard'
            WHERE resource_profile IS NULL
            """
        )

        # Enforce a database-level default and NOT NULL constraint.
        if connection.dialect.name == "postgresql":
            connection.exec_driver_sql(
                """
                ALTER TABLE deployments
                ALTER COLUMN resource_profile SET DEFAULT 'standard'
                """
            )

            connection.exec_driver_sql(
                """
                ALTER TABLE deployments
                ALTER COLUMN resource_profile SET NOT NULL
                """
            )
