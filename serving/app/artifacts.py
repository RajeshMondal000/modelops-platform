import hashlib
import sys

from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import scipy
import sklearn


ARTIFACT_VERSION = 2


class PipelineArtifactError(RuntimeError):
    """Raised when a saved preprocessing artifact is invalid."""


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


def load_preprocessor_artifact(
    path: Path,
    expected_sha256: str,
) -> dict[str, Any]:

    if not path.is_file():
        raise FileNotFoundError(
            "The saved preprocessing artifact is missing."
        )

    actual_sha256 = sha256_file(path)

    if actual_sha256 != expected_sha256:
        raise PipelineArtifactError(
            "The preprocessing artifact checksum does not match."
        )

    # Only load preprocessing artifacts produced and stored
    # internally by the ModelOps platform.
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
            "The preprocessing pipeline was created with "
            "different library versions. "
            f"Saved versions: {stored_versions}. "
            f"Current versions: {current_versions}."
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

    for key in required_keys - {"preprocessor"}:
        value = artifact[key]

        if (
            not isinstance(value, list)
            or not all(isinstance(item, str) for item in value)
        ):
            raise PipelineArtifactError(
                f"Invalid preprocessing metadata: {key}."
            )

    return artifact