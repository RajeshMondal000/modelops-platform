from celery import Celery

from app.core.config import settings


celery_app = Celery(
    "modelops",
    broker=settings.celery_broker_url,
    include=[
        "app.tasks.training",
    ],
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],

    timezone="UTC",
    enable_utc=True,

    task_track_started=True,

    task_acks_late=True,
    task_reject_on_worker_lost=True,

    worker_prefetch_multiplier=1,

    broker_connection_retry_on_startup=True,
)