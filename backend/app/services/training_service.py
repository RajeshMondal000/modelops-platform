import logging
import math

from pathlib import Path

import mlflow
import mlflow.sklearn as mlflow_sklearn
import numpy as np
import pandas as pd

from sklearn.base import clone
from sklearn.ensemble import (
    ExtraTreesClassifier,
    ExtraTreesRegressor,
    RandomForestClassifier,
    RandomForestRegressor,
)
from sklearn.linear_model import (
    LinearRegression,
    LogisticRegression,
)
from sklearn.metrics import (
    accuracy_score,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    precision_score,
    r2_score,
    recall_score,
)
from sklearn.model_selection import (
    KFold,
    StratifiedKFold,
    cross_validate,
)
from sklearn.tree import (
    DecisionTreeClassifier,
    DecisionTreeRegressor,
)

from app.core.config import settings
from app.models.dataset import Dataset
from app.models.preprocessing_run import PreprocessingRun
from app.models.training_run import TrainingRun
from app.services.preprocessing_artifacts import sha256_file
from app.services.storage import resolve_storage_key


logger = logging.getLogger("modelops.training")


CLASSIFICATION_MODELS = {
    "logistic_regression",
    "decision_tree",
    "random_forest",
    "extra_trees",
}

REGRESSION_MODELS = {
    "linear_regression",
    "decision_tree",
    "random_forest",
    "extra_trees",
}

CLASSIFICATION_METRICS = {
    "accuracy",
    "precision_weighted",
    "recall_weighted",
    "f1_weighted",
}

REGRESSION_METRICS = {
    "mae",
    "rmse",
    "r2",
}

TREE_BASED_MODELS = {
    "decision_tree",
    "random_forest",
    "extra_trees",
}

# Explicitly reviewed type required by scikit-learn tree estimators.
SKOPS_TREE_TRUSTED_TYPES = [
    "sklearn.tree._tree.Tree",
]


def resolve_selection_metric(
    task_type: str,
    selection_metric: str | None,
) -> str:

    if task_type == "classification":

        metric = selection_metric or "f1_weighted"

        if metric not in CLASSIFICATION_METRICS:
            raise ValueError(
                "Invalid selection metric for classification. "
                f"Allowed metrics: {sorted(CLASSIFICATION_METRICS)}"
            )

        return metric

    if task_type == "regression":

        metric = selection_metric or "rmse"

        if metric not in REGRESSION_METRICS:
            raise ValueError(
                "Invalid selection metric for regression. "
                f"Allowed metrics: {sorted(REGRESSION_METRICS)}"
            )

        return metric

    raise ValueError(
        f"Unsupported task type: {task_type}"
    )


def validate_training_request(
    task_type: str,
    payload,
) -> str:

    if task_type == "classification":
        allowed_models = CLASSIFICATION_MODELS

    elif task_type == "regression":
        allowed_models = REGRESSION_MODELS

    else:
        raise ValueError(
            f"Unsupported task type: {task_type}"
        )

    invalid_models = [
        model
        for model in payload.model_names
        if model not in allowed_models
    ]

    if invalid_models:
        raise ValueError(
            f"Models {invalid_models} are not valid for "
            f"{task_type}."
        )

    return resolve_selection_metric(
        task_type,
        payload.selection_metric,
    )


def build_estimators(
    task_type: str,
    random_state: int,
) -> dict:

    if task_type == "classification":

        return {
            "logistic_regression": LogisticRegression(
                max_iter=1000,
                random_state=random_state,
            ),

            "decision_tree": DecisionTreeClassifier(
                random_state=random_state,
            ),

            "random_forest": RandomForestClassifier(
                n_estimators=150,
                random_state=random_state,
                n_jobs=1,
            ),

            "extra_trees": ExtraTreesClassifier(
                n_estimators=150,
                random_state=random_state,
                n_jobs=1,
            ),
        }

    return {
        "linear_regression": LinearRegression(
            n_jobs=1,
        ),

        "decision_tree": DecisionTreeRegressor(
            random_state=random_state,
        ),

        "random_forest": RandomForestRegressor(
            n_estimators=150,
            random_state=random_state,
            n_jobs=1,
        ),

        "extra_trees": ExtraTreesRegressor(
            n_estimators=150,
            random_state=random_state,
            n_jobs=1,
        ),
    }


def load_dataset_dataframe(dataset: Dataset) -> pd.DataFrame:

    path = resolve_storage_key(dataset.storage_key)

    if not path.is_file():
        raise FileNotFoundError(
            f"Dataset file is missing: {dataset.filename}"
        )

    if sha256_file(path) != dataset.sha256:
        raise ValueError(
            f"Dataset integrity check failed: {dataset.filename}"
        )

    dataframe = pd.read_csv(
        path,
        encoding="utf-8-sig",
        low_memory=False,
    )

    if dataframe.empty:
        raise ValueError(
            f"Dataset {dataset.filename} contains no rows."
        )

    if dataframe.columns.duplicated().any():
        raise ValueError(
            f"Dataset {dataset.filename} has duplicate columns."
        )

    if len(dataframe) != dataset.row_count:
        raise ValueError(
            f"Dataset row count mismatch: {dataset.filename}"
        )

    if dataframe.columns.tolist() != dataset.columns:
        raise ValueError(
            f"Dataset schema mismatch: {dataset.filename}"
        )

    return dataframe


def load_training_data(
    preprocessing_run: PreprocessingRun,
    train_dataset: Dataset,
    test_dataset: Dataset,
):

    target = preprocessing_run.target_column
    feature_columns = preprocessing_run.feature_columns

    if not feature_columns:
        raise ValueError(
            "The preprocessing run contains no feature columns."
        )

    if target in feature_columns:
        raise ValueError(
            "The target column must not be part of the feature schema."
        )

    expected_columns = feature_columns + [target]

    train_df = load_dataset_dataframe(train_dataset)
    test_df = load_dataset_dataframe(test_dataset)

    if train_df.columns.tolist() != expected_columns:
        raise ValueError(
            "Training dataset schema does not match "
            "the preprocessing run."
        )

    if test_df.columns.tolist() != expected_columns:
        raise ValueError(
            "Test dataset schema does not match "
            "the preprocessing run."
        )

    X_train = train_df[feature_columns].copy()
    X_test = test_df[feature_columns].copy()

    for column in feature_columns:

        X_train[column] = pd.to_numeric(
            X_train[column],
            errors="coerce",
        )

        X_test[column] = pd.to_numeric(
            X_test[column],
            errors="coerce",
        )

    X_train = X_train.astype("float64")
    X_test = X_test.astype("float64")

    if X_train.isna().any().any() or X_test.isna().any().any():
        raise ValueError(
            "Prepared datasets contain missing feature values."
        )

    if not np.isfinite(X_train.to_numpy()).all():
        raise ValueError(
            "Training features contain non-finite values."
        )

    if not np.isfinite(X_test.to_numpy()).all():
        raise ValueError(
            "Test features contain non-finite values."
        )

    y_train = train_df[target].copy()
    y_test = test_df[target].copy()

    if y_train.isna().any() or y_test.isna().any():
        raise ValueError(
            "Prepared datasets contain missing target values."
        )

    if preprocessing_run.task_type == "regression":

        y_train = pd.to_numeric(
            y_train,
            errors="coerce",
        )

        y_test = pd.to_numeric(
            y_test,
            errors="coerce",
        )

        if y_train.isna().any() or y_test.isna().any():
            raise ValueError(
                "Regression targets must be numeric."
            )

        if not np.isfinite(y_train.to_numpy(dtype=float)).all():
            raise ValueError(
                "Training targets contain non-finite values."
            )

        if not np.isfinite(y_test.to_numpy(dtype=float)).all():
            raise ValueError(
                "Test targets contain non-finite values."
            )

    if y_train.nunique() < 2:
        raise ValueError(
            "The training dataset must contain at least "
            "two distinct target values."
        )

    return X_train, X_test, y_train, y_test


def get_cv_configuration(
    task_type: str,
    y_train: pd.Series,
    cv_folds: int,
    random_state: int,
):

    if len(y_train) < cv_folds:
        raise ValueError(
            "The training dataset has fewer rows than CV folds."
        )

    if task_type == "classification":

        smallest_class = int(
            y_train.value_counts().min()
        )

        if smallest_class < cv_folds:
            raise ValueError(
                "The smallest target class has fewer records "
                f"than the requested {cv_folds} CV folds. "
                f"Smallest class size: {smallest_class}."
            )

        return StratifiedKFold(
            n_splits=cv_folds,
            shuffle=True,
            random_state=random_state,
        )

    return KFold(
        n_splits=cv_folds,
        shuffle=True,
        random_state=random_state,
    )


def get_scoring(task_type: str) -> dict:

    if task_type == "classification":

        return {
            "accuracy": "accuracy",
            "precision_weighted": "precision_weighted",
            "recall_weighted": "recall_weighted",
            "f1_weighted": "f1_weighted",
        }

    return {
        "mae": "neg_mean_absolute_error",
        "rmse": "neg_root_mean_squared_error",
        "r2": "r2",
    }


def normalize_cv_metrics(
    raw_scores: dict,
    scoring: dict,
) -> dict:

    metrics = {}

    for metric_name in scoring:

        values = np.asarray(
            raw_scores[f"test_{metric_name}"],
            dtype=float,
        )

        # sklearn returns negative values for loss metrics
        # so that higher scores always mean better performance.
        if metric_name in {"mae", "rmse"}:
            values = -values

        mean_value = float(np.mean(values))
        std_value = float(np.std(values))

        if not math.isfinite(mean_value) or not math.isfinite(std_value):
            raise ValueError(
                f"Cross-validation produced invalid {metric_name}."
            )

        metrics[metric_name] = {
            "mean": mean_value,
            "std": std_value,
        }

    return metrics


def calculate_test_metrics(
    task_type: str,
    y_true,
    predictions,
) -> dict:

    if task_type == "classification":

        return {
            "accuracy": float(
                accuracy_score(y_true, predictions)
            ),

            "precision_weighted": float(
                precision_score(
                    y_true,
                    predictions,
                    average="weighted",
                    zero_division=0,
                )
            ),

            "recall_weighted": float(
                recall_score(
                    y_true,
                    predictions,
                    average="weighted",
                    zero_division=0,
                )
            ),

            "f1_weighted": float(
                f1_score(
                    y_true,
                    predictions,
                    average="weighted",
                    zero_division=0,
                )
            ),
        }

    mse = mean_squared_error(
        y_true,
        predictions,
    )

    return {
        "mae": float(
            mean_absolute_error(y_true, predictions)
        ),

        "rmse": float(
            np.sqrt(mse)
        ),

        "r2": float(
            r2_score(y_true, predictions)
        ),
    }


def execute_training_experiment(
    training_run: TrainingRun,
    preprocessing_run: PreprocessingRun,
    train_dataset: Dataset,
    test_dataset: Dataset,
) -> dict:

    task_type = preprocessing_run.task_type

    config = training_run.config

    model_names = config["model_names"]
    cv_folds = config["cv_folds"]
    random_state = config["random_state"]
    selection_metric = config["selection_metric"]

    # ---------------------------------------------
    # 1. Load and validate prepared datasets
    # ---------------------------------------------

    X_train, X_test, y_train, y_test = load_training_data(
        preprocessing_run,
        train_dataset,
        test_dataset,
    )

    cv = get_cv_configuration(
        task_type,
        y_train,
        cv_folds,
        random_state,
    )

    scoring = get_scoring(task_type)

    estimators = build_estimators(
        task_type,
        random_state,
    )

    # ---------------------------------------------
    # 2. Connect to local MLflow
    # ---------------------------------------------

    mlflow.set_tracking_uri(
        settings.mlflow_tracking_uri
    )

    experiment = mlflow.set_experiment(
        "ModelOps"
    )

    candidate_results = []
    successful_estimators = {}

    # For loss metrics, lower values are better.
    lower_is_better = selection_metric in {
        "mae",
        "rmse",
    }

    # ---------------------------------------------
    # 3. Run parent experiment
    # ---------------------------------------------

    with mlflow.start_run(
        experiment_id=experiment.experiment_id,
        run_name=f"training-{training_run.id[:8]}",
    ) as parent_run:

        parent_run_id = parent_run.info.run_id

        mlflow.set_tags({
            "modelops.training_run_id": training_run.id,
            "modelops.preprocessing_run_id": preprocessing_run.id,
            "modelops.task_type": task_type,
        })

        mlflow.log_params({
            "task_type": task_type,
            "preprocessing_run_id": preprocessing_run.id,
            "train_dataset_id": train_dataset.id,
            "test_dataset_id": test_dataset.id,
            "cv_folds": cv_folds,
            "random_state": random_state,
            "selection_metric": selection_metric,
            "feature_count": len(preprocessing_run.feature_columns),
            "model_candidates": ",".join(model_names),
        })

        # -----------------------------------------
        # 4. Evaluate candidates using training CV
        # -----------------------------------------

        for model_name in model_names:

            estimator = clone(
                estimators[model_name]
            )

            candidate_run_id = None

            try:

                with mlflow.start_run(
                    run_name=model_name,
                    nested=True,
                ) as candidate_run:

                    candidate_run_id = candidate_run.info.run_id

                    mlflow.log_params({
                        "model_name": model_name,
                        "cv_folds": cv_folds,
                        "random_state": random_state,
                    })

                    estimator_params = {
                        f"estimator_{key}": str(value)
                        for key, value in estimator.get_params(
                            deep=False
                        ).items()
                    }

                    mlflow.log_params(
                        estimator_params
                    )

                    scores = cross_validate(
                        estimator,
                        X_train,
                        y_train,
                        cv=cv,
                        scoring=scoring,
                        n_jobs=1,
                        return_train_score=False,
                        error_score="raise",
                    )

                    cv_metrics = normalize_cv_metrics(
                        scores,
                        scoring,
                    )

                    for metric_name, values in cv_metrics.items():

                        mlflow.log_metrics({
                            f"cv_mean_{metric_name}": values["mean"],
                            f"cv_std_{metric_name}": values["std"],
                        })

                    selected_value = cv_metrics[
                        selection_metric
                    ]["mean"]

                    selection_score = (
                        -selected_value
                        if lower_is_better
                        else selected_value
                    )

                    if not math.isfinite(selection_score):
                        raise ValueError(
                            "Invalid model selection score."
                        )

                    mlflow.set_tag(
                        "candidate_status",
                        "completed",
                    )

                    candidate_results.append({
                        "model_name": model_name,
                        "status": "completed",
                        "cv_metrics": cv_metrics,
                        "selection_score": selection_score,
                        "mlflow_run_id": candidate_run_id,
                    })

                    successful_estimators[model_name] = estimator

            except Exception as exc:

                logger.exception(
                    "Candidate training failed: %s",
                    model_name,
                )

                candidate_results.append({
                    "model_name": model_name,
                    "status": "failed",
                    "error": str(exc)[:500],
                    "mlflow_run_id": candidate_run_id,
                })

        # -----------------------------------------
        # 5. Select the best candidate
        # -----------------------------------------

        successful_results = [
            item
            for item in candidate_results
            if item["status"] == "completed"
        ]

        if not successful_results:
            raise RuntimeError(
                "All selected model candidates failed."
            )

        best_result = max(
            successful_results,
            key=lambda item: item["selection_score"],
        )

        best_model_name = best_result["model_name"]

        # -----------------------------------------
        # 6. Refit best model on complete train set
        # -----------------------------------------

        best_estimator = clone(
            successful_estimators[best_model_name]
        )

        best_estimator.fit(
            X_train,
            y_train,
        )

        # -----------------------------------------
        # 7. Evaluate once on untouched test set
        # -----------------------------------------

        predictions = best_estimator.predict(
            X_test
        )

        test_metrics = calculate_test_metrics(
            task_type,
            y_test,
            predictions,
        )

        for metric_name, value in test_metrics.items():

            if not math.isfinite(value):
                raise ValueError(
                    f"Test evaluation generated invalid {metric_name}."
                )

        mlflow.log_metrics({
            f"test_{name}": value
            for name, value in test_metrics.items()
        })

        mlflow.set_tags({
            "modelops.best_model": best_model_name,
            "modelops.selection_metric": selection_metric,
        })

                # -----------------------------------------
        # 8. Log final fitted model to MLflow
        # -----------------------------------------

        skops_trusted_types = (
            SKOPS_TREE_TRUSTED_TYPES
            if best_model_name in TREE_BASED_MODELS
            else []
        )

        model_info = mlflow_sklearn.log_model(
            sk_model=best_estimator,
            name="model",
            input_example=X_test.head(
                min(5, len(X_test))
            ),
            serialization_format=(
                mlflow_sklearn.SERIALIZATION_FORMAT_SKOPS
            ),
            skops_trusted_types=skops_trusted_types,
        )

        model_uri = model_info.model_uri

    return {
        "task_type": task_type,

        "selection_metric": selection_metric,

        "cv_folds": cv_folds,

        "candidate_results": candidate_results,

        "best_model_name": best_model_name,

        "best_cv_metrics": best_result["cv_metrics"],

        "test_metrics": test_metrics,

        "feature_count": len(preprocessing_run.feature_columns),

        "train_rows": len(X_train),

        "test_rows": len(X_test),

        "mlflow_run_id": parent_run_id,

        "model_uri": model_uri,
    }