
import csv
import hashlib
import logging
import math
import os

from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import numpy as np
import pandas as pd

from scipy import sparse
from sqlalchemy.orm import Session

from app.models.dataset import Dataset
from app.models.preprocessing_run import PreprocessingRun
from app.services.preprocessing_artifacts import (
    PipelineArtifactError,
    load_preprocessor_artifact,
    sha256_file,
)
from app.services.storage import (
    ensure_dataset_directory,
    resolve_storage_key,
)


logger = logging.getLogger("modelops.transform")


class DatasetIntegrityError(RuntimeError):
    pass


def write_feature_matrix_csv(
    path: Path,
    matrix,
    feature_columns: list[str],
) -> None:

    with path.open(
        "w",
        encoding="utf-8",
        newline="",
    ) as stream:

        writer = csv.writer(stream)
        writer.writerow(feature_columns)

        for index in range(matrix.shape[0]):

            if sparse.issparse(matrix):
                values = matrix.getrow(index).toarray().ravel()
            else:
                values = np.asarray(matrix[index]).ravel()

            output_values = []

            for value in values:

                number = float(value)

                if not math.isfinite(number):
                    raise ValueError(
                        "Transformation generated a non-finite feature value."
                    )

                output_values.append(number)

            writer.writerow(output_values)


def transform_dataset_with_run(
    db: Session,
    run: PreprocessingRun,
    source_dataset: Dataset,
    source_path: Path,
) -> tuple[Dataset, int]:

    run_config = run.config or {}

    artifact_metadata = run_config.get(
        "preprocessor_artifact"
    )

    if not artifact_metadata:
        raise PipelineArtifactError(
            "This preprocessing run has no saved fitted pipeline. "
            "Create a new preprocessing run before applying it."
        )

    storage_key = artifact_metadata.get("storage_key")

    # The artifact name is generated from the preprocessing run ID.
    # Do not allow an arbitrary DB value to select another file.
    expected_storage_key = f"{run.id}.joblib"

    if storage_key != expected_storage_key:
        raise PipelineArtifactError(
            "Invalid preprocessing artifact reference."
        )

    artifact_path = resolve_storage_key(storage_key)

    if not source_path.is_file():
        raise FileNotFoundError(
            "The input dataset file is missing."
        )

    # Ensure the original dataset has not changed since upload.
    if sha256_file(source_path) != source_dataset.sha256:
        raise DatasetIntegrityError(
            "The input dataset has changed since upload. "
            "Re-upload it before applying the preprocessing pipeline."
        )

    artifact = load_preprocessor_artifact(
        path=artifact_path,
        expected_sha256=artifact_metadata["sha256"],
    )

    try:

        dataframe = pd.read_csv(
            source_path,
            encoding="utf-8-sig",
            low_memory=False,
            keep_default_na=True,
            na_values=[
                "",
                "NA",
                "N/A",
                "NaN",
                "null",
                "None",
                "<NA>",
                "NaT",
            ],
        )

    except (UnicodeDecodeError, pd.errors.ParserError) as exc:
        raise ValueError(
            "The input dataset is not a valid UTF-8 CSV."
        ) from exc

    if dataframe.empty:
        raise ValueError(
            "The input dataset contains no data rows."
        )

    if dataframe.columns.duplicated().any():
        raise ValueError(
            "The input dataset contains duplicate column names."
        )

    input_columns = artifact["input_feature_columns"]
    numeric_columns = artifact["numeric_columns"]
    categorical_columns = artifact["categorical_columns"]
    output_columns = artifact["feature_columns"]

    missing_columns = [
        column
        for column in input_columns
        if column not in dataframe.columns
    ]

    if missing_columns:
        raise ValueError(
            "The input dataset is missing required feature columns: "
            + ", ".join(missing_columns)
        )

    # Ignore target columns, identifiers and any extra columns
    # that were not part of the original feature pipeline.
    features = dataframe[input_columns].copy()

    # Match numeric normalization used during training.
    for column in numeric_columns:

        features[column] = pd.to_numeric(
            features[column],
            errors="coerce",
        )

        features[column] = features[column].replace(
            [np.inf, -np.inf],
            np.nan,
        )

    # Match categorical normalization used during training.
    for column in categorical_columns:

        features[column] = (
            features[column]
            .map(
                lambda value: (
                    str(value)
                    if pd.notna(value)
                    else np.nan
                )
            )
            .astype(object)
        )

    preprocessor = artifact["preprocessor"]

    try:

        # Transform only. Never call fit() or fit_transform() here.
        transformed = preprocessor.transform(features)

    except Exception as exc:
        logger.exception(
            "Saved preprocessing pipeline failed: %s",
            run.id,
        )

        raise ValueError(
            "The saved pipeline could not transform this dataset."
        ) from exc

    actual_output_columns = [
        str(name)
        for name in preprocessor.get_feature_names_out()
    ]

    if actual_output_columns != output_columns:
        raise PipelineArtifactError(
            "The saved pipeline output schema does not match its metadata."
        )

    if transformed.shape[1] != len(output_columns):
        raise PipelineArtifactError(
            "The transformed feature count does not match the saved schema."
        )

    # ---------------------------------------------
    # Persist transformed output as a new dataset
    # ---------------------------------------------

    output_id = str(uuid4())
    storage_key = f"{output_id}.csv"

    root = ensure_dataset_directory()

    temporary_path = root / f"{output_id}.part"
    final_path = root / storage_key

    try:

        write_feature_matrix_csv(
            path=temporary_path,
            matrix=transformed,
            feature_columns=output_columns,
        )

        os.replace(
            temporary_path,
            final_path,
        )

        source_stem = Path(source_dataset.filename).stem[:150]

        output_dataset = Dataset(
            id=output_id,
            filename=f"{source_stem}_transformed.csv",
            storage_key=storage_key,
            file_format="csv",
            size_bytes=final_path.stat().st_size,
            sha256=sha256_file(final_path),
            row_count=len(dataframe),
            columns=output_columns,
        )

        # Record lineage in the existing JSON configuration.
        updated_config = dict(run_config)

        applications = list(
            updated_config.get("applied_to_datasets", [])
        )

        applications.append({
            "input_dataset_id": source_dataset.id,
            "output_dataset_id": output_id,
            "rows_transformed": len(dataframe),
            "created_at": datetime.now(
                timezone.utc
            ).isoformat(),
        })

        updated_config["applied_to_datasets"] = applications

        run.config = updated_config

        db.add(output_dataset)
        db.commit()
        db.refresh(output_dataset)

        return output_dataset, len(dataframe)

    except Exception:

        db.rollback()

        temporary_path.unlink(missing_ok=True)
        final_path.unlink(missing_ok=True)

        raise
