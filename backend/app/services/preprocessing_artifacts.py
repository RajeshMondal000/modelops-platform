
import hashlib
from pathlib import Path
from typing import Any

import joblib
import pandas as pd
import sklearn

import sys

import numpy as np
import scipy

ARTIFACT_VERSION = 2


class PipelineArtifactError(RuntimeError):
    """Raised when a saved pipeline cannot safely be reused."""


def sha256_file(path: Path) -> str:

    checksum = hashlib.sha256()

    with path.open("rb") as stream:
        for chunk in iter(
            lambda: stream.read(1024 * 1024),
            b"",
        ):
            checksum.update(chunk)

    return checksum.hexdigest()


def get_library_versions() -> dict[str, str]:

    return {
        "python": (
            f"{sys.version_info.major}."
            f"{sys.version_info.minor}"
        ),
        "numpy": np.__version__,
        "scipy": scipy.__version__,
        "scikit_learn": sklearn.__version__,
        "pandas": pd.__version__,
        "joblib": joblib.__version__,
    }


def save_preprocessor_artifact(
    path: Path,
    preprocessor: Any,
    input_feature_columns: list[str],
    numeric_columns: list[str],
    categorical_columns: list[str],
    feature_columns: list[str],
) -> dict:

    versions = get_library_versions()

    artifact = {
        "artifact_version": ARTIFACT_VERSION,
        "preprocessor": preprocessor,
        "input_feature_columns": input_feature_columns,
        "numeric_columns": numeric_columns,
        "categorical_columns": categorical_columns,
        "feature_columns": feature_columns,
        "versions": versions,
    }

    joblib.dump(
        artifact,
        path,
        compress=3,
    )

    return {
        "format": "joblib",
        "artifact_version": ARTIFACT_VERSION,
        "sha256": sha256_file(path),
        "versions": versions,
    }


def load_preprocessor_artifact(
    path: Path,
    expected_sha256: str,
) -> dict:

    if not path.is_file():
        raise FileNotFoundError(
            "The saved preprocessing artifact is missing."
        )

    actual_sha256 = sha256_file(path)

    if actual_sha256 != expected_sha256:
        raise PipelineArtifactError(
            "The preprocessing artifact checksum does not match."
        )

    # Important: only load artifacts generated and stored internally
    # by ModelOps. Never load joblib files supplied by users.
    try:
        artifact = joblib.load(path)

    except Exception as exc:
        raise PipelineArtifactError(
            "The saved preprocessing artifact could not be loaded."
        ) from exc

    if not isinstance(artifact, dict):
        raise PipelineArtifactError(
            "Invalid preprocessing artifact structure."
        )

    if artifact.get("artifact_version") != ARTIFACT_VERSION:
        raise PipelineArtifactError(
            "Unsupported preprocessing artifact version."
        )

    stored_versions = artifact.get("versions", {})
    current_versions = get_library_versions()

    if stored_versions != current_versions:
        raise PipelineArtifactError(
            "The pipeline was created with different library versions. "
            f"Saved versions: {stored_versions}. "
            f"Current versions: {current_versions}. "
            "Recreate the preprocessing run in the current runtime."
        )

    required_keys = {
        "preprocessor",
        "input_feature_columns",
        "numeric_columns",
        "categorical_columns",
        "feature_columns",
    }

    if not required_keys.issubset(artifact):
        raise PipelineArtifactError(
            "The preprocessing artifact is incomplete."
        )

    return artifact
