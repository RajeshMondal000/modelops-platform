
from collections.abc import Generator

from sqlalchemy import create_engine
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

    Base.metadata.create_all(bind=engine)



def get_db() -> Generator[Session, None, None]:

    db = SessionLocal()

    try:
        yield db
    finally:
        db.close()
