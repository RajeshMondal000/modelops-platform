
from pathlib import Path

from app.core.config import settings


def ensure_dataset_directory() -> Path:

    root = settings.dataset_storage_path.expanduser().resolve()
    root.mkdir(parents=True, exist_ok=True)

    return root


def resolve_storage_key(storage_key: str) -> Path:

    # Storage keys must be plain generated filenames.
    if (
        not storage_key
        or storage_key != Path(storage_key).name
        or "/" in storage_key
        or "\\" in storage_key
    ):
        raise ValueError("Invalid dataset storage key.")

    root = ensure_dataset_directory()
    target = (root / storage_key).resolve()

    if target.parent != root:
        raise ValueError("Dataset path is outside the storage directory.")

    return target
