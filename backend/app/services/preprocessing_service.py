
import csv
import hashlib
import logging
import math
import os
from typing import Any

from pathlib import Path
from uuid import uuid4

import numpy as np
import pandas as pd

from scipy import sparse

from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import (
    MinMaxScaler,
    OneHotEncoder,
    RobustScaler,
    StandardScaler,
)

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.dataset import Dataset
from app.models.preprocessing_run import PreprocessingRun
from app.schemas.preprocessing import PreprocessingRequest
from app.services.storage import ensure_dataset_directory
from app.services.preprocessing_artifacts import (
    save_preprocessor_artifact,
)


logger = logging.getLogger("modelops.preprocessing")


def sha256_file(path: Path) -> str:

    checksum = hashlib.sha256()

    with path.open("rb") as stream:
        for chunk in iter(
            lambda: stream.read(1024 * 1024),
            b"",
        ):
            checksum.update(chunk)

    return checksum.hexdigest()


def get_scaler(name: str):

    if name == "standard":
        return StandardScaler()

    if name == "minmax":
        return MinMaxScaler()

    if name == "robust":
        return RobustScaler()

    return "passthrough"


def write_transformed_csv(
    path: Path,
    matrix,
    feature_names: list[str],
    target_name: str,
    target_values: pd.Series,
) -> None:
    """
    Write transformed features and the original target to CSV.

    Sparse feature matrices are written one row at a time,
    avoiding conversion of the entire matrix to a dense array.
    """

    if target_name in feature_names:
        raise ValueError(
            "A transformed feature name conflicts with the target column."
        )

    with path.open(
        "w",
        encoding="utf-8",
        newline="",
    ) as stream:

        writer = csv.writer(stream)

        writer.writerow(feature_names + [target_name])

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
                        "Preprocessing generated a non-finite feature value."
                    )

                output_values.append(number)

            target_value = target_values.iloc[index]

            if pd.isna(target_value):
                target_value = ""
            elif isinstance(target_value, np.generic):
                target_value = target_value.item()

            writer.writerow(output_values + [target_value])


def execute_preprocessing(
    db: Session,
    source_dataset: Dataset,
    source_path: Path,
    request: PreprocessingRequest,
) -> PreprocessingRun:
    """
    Create a reproducible train/test preprocessing run.

    - Original dataset is never modified.
    - Target column is kept separate from feature transformations.
    - Missing-target rows are removed.
    - Split happens before fitting transformations.
    - Imputers, encoders and scalers are fit only on training data.
    - Output train/test CSVs and run metadata are persisted.
    """

    run_id = str(uuid4())

    root = ensure_dataset_directory()

    train_dataset_id = str(uuid4())
    test_dataset_id = str(uuid4())

    train_storage_key = f"{train_dataset_id}.csv"
    test_storage_key = f"{test_dataset_id}.csv"

    train_temp_path = root / f"{train_dataset_id}.part"
    test_temp_path = root / f"{test_dataset_id}.part"

    train_final_path = root / train_storage_key
    test_final_path = root / test_storage_key

    artifact_storage_key = f"{run_id}.joblib"

    artifact_temp_path = root / f"{run_id}.joblib.part"
    artifact_final_path = root / artifact_storage_key

    try:

        # ---------------------------------------------
        # 1. Verify source integrity
        # ---------------------------------------------

        actual_checksum = sha256_file(source_path)

        if actual_checksum != source_dataset.sha256:
            raise ValueError(
                "The source dataset file has changed since upload. "
                "Re-upload it before preprocessing."
            )

        # ---------------------------------------------
        # 2. Load source CSV
        # ---------------------------------------------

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

        if dataframe.empty:
            raise ValueError(
                "The source dataset has no data rows."
            )

        if dataframe.columns.duplicated().any():
            raise ValueError(
                "The source dataset contains duplicate column names."
            )

        rows_before = len(dataframe)

        if request.target_column not in dataframe.columns:
            raise ValueError(
                f"Target column '{request.target_column}' "
                "does not exist in the dataset."
            )

        # ---------------------------------------------
        # 3. Validate column selections
        # ---------------------------------------------

        available_columns = set(dataframe.columns)

        selected_columns = (
            set(request.ignored_columns)
            | set(request.numeric_columns)
            | set(request.categorical_columns)
            | {request.target_column}
        )

        unknown_columns = selected_columns - available_columns

        if unknown_columns:
            raise ValueError(
                "Unknown columns: "
                + ", ".join(sorted(unknown_columns))
            )

        # ---------------------------------------------
        # 4. Remove duplicate rows
        # ---------------------------------------------

        if request.drop_duplicates:

            dataframe = dataframe.drop_duplicates()

        duplicate_rows_removed = rows_before - len(dataframe)

        # ---------------------------------------------
        # 5. Separate target and remove missing targets
        # ---------------------------------------------

        if request.task_type == "regression":

            target = pd.to_numeric(
                dataframe[request.target_column],
                errors="coerce",
            )

            target = target.replace(
                [np.inf, -np.inf],
                np.nan,
            )

        else:

            target = (
                dataframe[request.target_column]
                .astype("string")
                .astype(object)
            )

        valid_target = target.notna()

        missing_target_rows_removed = int(
            (~valid_target).sum()
        )

        dataframe = dataframe.loc[valid_target].copy()
        target = target.loc[valid_target].copy()

        if len(dataframe) < 2:
            raise ValueError(
                "Not enough rows remain after removing missing targets."
            )

        target = target.reset_index(drop=True)

        # ---------------------------------------------
        # 6. Prepare features
        # ---------------------------------------------

        excluded_columns = [
            request.target_column,
            *request.ignored_columns,
        ]

        features = dataframe.drop(
            columns=excluded_columns,
        ).reset_index(drop=True)

        dataframe = dataframe.reset_index(drop=True)

        # Remove all-empty feature columns.
        dropped_empty_columns = [
            column
            for column in features.columns
            if features[column].isna().all()
        ]

        if dropped_empty_columns:
            features = features.drop(
                columns=dropped_empty_columns,
            )

        if features.empty:
            raise ValueError(
                "No usable feature columns remain after exclusions."
            )

        # ---------------------------------------------
        # 7. Resolve feature types
        # ---------------------------------------------

        numeric_override = set(request.numeric_columns)
        categorical_override = set(request.categorical_columns)

        numeric_columns: list[str] = []
        categorical_columns: list[str] = []

        for column in features.columns:

            series = features[column]

            if column in numeric_override:
                numeric_columns.append(column)

            elif column in categorical_override:
                categorical_columns.append(column)

            elif (
                pd.api.types.is_numeric_dtype(series.dtype)
                and not pd.api.types.is_bool_dtype(series.dtype)
            ):
                numeric_columns.append(column)

            else:
                categorical_columns.append(column)

        # Explicit conversion for numeric overrides.
        for column in numeric_columns:

            features[column] = pd.to_numeric(
                features[column],
                errors="coerce",
            )

            features[column] = features[column].replace(
                [np.inf, -np.inf],
                np.nan,
            )

        # Keep categorical fields as object strings so that
        # missing values can be handled by SimpleImputer.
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

        if not numeric_columns and not categorical_columns:
            raise ValueError(
                "No numeric or categorical features are available."
            )

        # ---------------------------------------------
        # 8. Validate classification/regression targets
        # ---------------------------------------------

        if request.task_type == "classification":

            class_counts = target.value_counts()

            if len(class_counts) < 2:
                raise ValueError(
                    "Classification requires at least two target classes."
                )

            if class_counts.min() < 2:
                raise ValueError(
                    "Each classification class must have at least "
                    "two records for a stratified train/test split."
                )

            stratify_target = target

        else:

            if not pd.api.types.is_numeric_dtype(target.dtype):
                raise ValueError(
                    "Regression target must be numeric."
                )

            stratify_target = None

        # ---------------------------------------------
        # 9. Split BEFORE fitting preprocessing
        # ---------------------------------------------

        try:

            X_train, X_test, y_train, y_test = train_test_split(
                features,
                target,
                test_size=request.test_size,
                random_state=request.random_state,
                shuffle=True,
                stratify=stratify_target,
            )

        except ValueError as exc:
            raise ValueError(
                f"Could not create the requested train/test split: {exc}"
            ) from exc

        # ---------------------------------------------
        # 10. Build numeric pipeline
        # ---------------------------------------------

        transformers = []

        if numeric_columns:

            numeric_steps: list[tuple[str, Any]] = [
                (
                    "imputer",
                    SimpleImputer(
                        strategy=request.numeric_imputation,
                        fill_value=request.numeric_fill_value,
                        keep_empty_features=True,
                    ),
                ),
            ]

            if request.scaling != "none":

                numeric_steps.append(
                    (
                        "scaler",
                        get_scaler(request.scaling),
                    )
                )

            numeric_pipeline = Pipeline(
                steps=numeric_steps,
            )

            transformers.append(
                (
                    "numeric",
                    numeric_pipeline,
                    numeric_columns,
                )
            )

        # ---------------------------------------------
        # 11. Build categorical pipeline
        # ---------------------------------------------

        if categorical_columns:

            categorical_pipeline = Pipeline(
                steps=[
                    (
                        "imputer",
                        SimpleImputer(
                            strategy=request.categorical_imputation,
                            fill_value=request.categorical_fill_value,
                            keep_empty_features=True,
                        ),
                    ),
                    (
                        "encoder",
                        OneHotEncoder(
                            handle_unknown="ignore",
                            max_categories=request.max_categories,
                            sparse_output=True,
                            dtype=np.float32,
                        ),
                    ),
                ]
            )

            transformers.append(
                (
                    "categorical",
                    categorical_pipeline,
                    categorical_columns,
                )
            )

        preprocessor = ColumnTransformer(
            transformers=transformers,
            remainder="drop",
            sparse_threshold=1.0,
            verbose_feature_names_out=False,
        )

        # ---------------------------------------------
        # 12. Fit ONLY on training data
        # ---------------------------------------------

        X_train_transformed = preprocessor.fit_transform(
            X_train
        )

        # Apply learned transformations to test data.
        X_test_transformed = preprocessor.transform(
            X_test
        )


        feature_columns = [
            str(name)
            for name in preprocessor.get_feature_names_out()
        ]


        # Persist the fitted pipeline and its exact feature schema.
        artifact_metadata = save_preprocessor_artifact(
            path=artifact_temp_path,
            preprocessor=preprocessor,
            input_feature_columns=[
                str(column) for column in features.columns
            ],
            numeric_columns=numeric_columns,
            categorical_columns=categorical_columns,
            feature_columns=feature_columns,
        )


        # ---------------------------------------------
        # 13. Save train/test CSV outputs
        # ---------------------------------------------

        y_train = y_train.reset_index(drop=True)
        y_test = y_test.reset_index(drop=True)

        write_transformed_csv(
            path=train_temp_path,
            matrix=X_train_transformed,
            feature_names=feature_columns,
            target_name=request.target_column,
            target_values=y_train,
        )

        write_transformed_csv(
            path=test_temp_path,
            matrix=X_test_transformed,
            feature_names=feature_columns,
            target_name=request.target_column,
            target_values=y_test,
        )

        # Atomic file moves after successful transformations.
        os.replace(train_temp_path, train_final_path)
        os.replace(test_temp_path, test_final_path)
        os.replace(artifact_temp_path, artifact_final_path, )

        # ---------------------------------------------
        # 14. Create output dataset records
        # ---------------------------------------------

        source_stem = Path(source_dataset.filename).stem[:180]

        train_filename = f"{source_stem}_train.csv"
        test_filename = f"{source_stem}_test.csv"

        train_columns = feature_columns + [request.target_column]

        train_dataset = Dataset(
            id=train_dataset_id,
            filename=train_filename,
            storage_key=train_storage_key,
            file_format="csv",
            size_bytes=train_final_path.stat().st_size,
            sha256=sha256_file(train_final_path),
            row_count=len(y_train),
            columns=train_columns,
        )

        test_dataset = Dataset(
            id=test_dataset_id,
            filename=test_filename,
            storage_key=test_storage_key,
            file_format="csv",
            size_bytes=test_final_path.stat().st_size,
            sha256=sha256_file(test_final_path),
            row_count=len(y_test),
            columns=train_columns,
        )

        # ---------------------------------------------
        # 15. Persist preprocessing run metadata
        # ---------------------------------------------

        effective_config = request.model_dump()

        
        effective_config.update({
            "resolved_numeric_columns": numeric_columns,
            "resolved_categorical_columns": categorical_columns,
            "dropped_empty_columns": dropped_empty_columns,
            "input_feature_columns": [
                str(column) for column in features.columns
            ],
            "fit_scope": "training_partition_only",
            "encoder": "OneHotEncoder",

            "preprocessor_artifact": {
                "storage_key": artifact_storage_key,
                "sha256": artifact_metadata["sha256"],
                "format": artifact_metadata["format"],
                "artifact_version": artifact_metadata["artifact_version"],
                "versions": artifact_metadata["versions"],
            },

            "applied_to_datasets": [],
        })


        run = PreprocessingRun(
            id=run_id,
            source_dataset_id=source_dataset.id,
            train_dataset_id=train_dataset_id,
            test_dataset_id=test_dataset_id,
            target_column=request.target_column,
            task_type=request.task_type,
            test_size=request.test_size,
            random_state=request.random_state,
            rows_before=rows_before,
            duplicate_rows_removed=duplicate_rows_removed,
            missing_target_rows_removed=missing_target_rows_removed,
            rows_after=len(target),
            train_rows=len(y_train),
            test_rows=len(y_test),
            dropped_empty_columns=dropped_empty_columns,
            feature_columns=feature_columns,
            config=effective_config,
        )

        db.add_all([
            train_dataset,
            test_dataset,
            run,
        ])

        db.commit()
        db.refresh(run)

        return run

    except Exception:

        db.rollback()

        train_temp_path.unlink(missing_ok=True)
        test_temp_path.unlink(missing_ok=True)

        train_final_path.unlink(missing_ok=True)
        test_final_path.unlink(missing_ok=True)

        artifact_temp_path.unlink(missing_ok=True)
        artifact_final_path.unlink(missing_ok=True)

        raise
