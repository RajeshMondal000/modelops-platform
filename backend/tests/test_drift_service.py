import numpy as np
import pandas as pd
import pytest

from app.services.drift_service import (
    identify_discrete_numeric_columns,
    smoothed_categorical_psi,
)


def expand_counts(counts: dict[int, int]) -> pd.Series:

    values = []

    for category, count in counts.items():
        values.extend([category] * count)

    return pd.Series(values, dtype="int64")


def test_sibsp_smoothed_psi():

    reference = expand_counts({
        0: 114,
        1: 45,
        2: 7,
        3: 6,
        4: 3,
        5: 2,
        8: 2,
    })

    current = expand_counts({
        0: 283,
        1: 110,
        2: 14,
        3: 4,
        4: 4,
        5: 1,
        8: 2,
    })

    score, detected = smoothed_categorical_psi(
        reference,
        current,
        None,
        0.1,
    )

    assert score == pytest.approx(
        0.0601775952,
        abs=1e-7,
    )

    assert detected is False


def test_parch_smoothed_psi():

    reference = expand_counts({
        0: 136,
        1: 24,
        2: 19,
    })

    current = expand_counts({
        0: 324,
        1: 52,
        2: 33,
        3: 3,
        4: 2,
        5: 1,
        6: 1,
        9: 2,
    })

    score, detected = smoothed_categorical_psi(
        reference,
        current,
        None,
        0.1,
    )

    assert score == pytest.approx(
        0.0209452734,
        abs=1e-7,
    )

    assert detected is False


def test_zero_frequency_categories_produce_finite_psi():

    reference = expand_counts({
        0: 100,
        1: 10,
    })

    current = expand_counts({
        0: 80,
        1: 10,
        7: 10,
    })

    score, detected = smoothed_categorical_psi(
        reference,
        current,
        None,
        0.1,
    )

    assert np.isfinite(score)
    assert score > 0.1
    assert detected is True


def test_identifies_integer_count_features():

    reference = pd.DataFrame({
        "SibSp": [0, 1, 2, 0, 1, 0],
        "Parch": [0, 1, 2, 0, 1, 0],
        "Age": [22.0, 38.5, 26.0, 35.2, 27.3, 40.1],
        "Fare": [7.25, 71.28, 7.92, 53.1, 8.05, 26.0],
    })

    current = pd.DataFrame({
        "SibSp": [0, 1, 3, 0, 2, 1],
        "Parch": [0, 1, 3, 0, 2, 1],
        "Age": [21.5, 31.2, 24.6, 37.8, 29.4, 42.1],
        "Fare": [12.5, 82.3, 15.75, 41.2, 9.5, 33.7],
    })

    result = identify_discrete_numeric_columns(
        reference_dataframe=reference,
        current_dataframe=current,
        numeric_columns=[
            "SibSp",
            "Parch",
            "Age",
            "Fare",
        ],
    )

    assert result == [
        "SibSp",
        "Parch",
    ]


def test_genuine_continuous_features_are_not_discrete():

    reference = pd.DataFrame({
        "Age": [
            22.5, 31.2, 45.7, 19.4, 33.8,
        ],
    })

    current = pd.DataFrame({
        "Age": [
            25.4, 30.6, 48.2, 20.9, 35.1,
        ],
    })

    result = identify_discrete_numeric_columns(
        reference_dataframe=reference,
        current_dataframe=current,
        numeric_columns=["Age"],
    )

    assert result == []


def test_apply_discrete_psi_updates_overall_summary():

    from app.services.drift_service import (
        apply_discrete_psi_results,
    )

    reference = pd.DataFrame({
        "SibSp": [0] * 114 + [1] * 45 + [2] * 7
        + [3] * 6 + [4] * 3 + [5] * 2 + [8] * 2,

        "Parch": [0] * 136 + [1] * 24 + [2] * 19,
    })

    current = pd.DataFrame({
        "SibSp": [0] * 283 + [1] * 110 + [2] * 14
        + [3] * 4 + [4] * 4 + [5] * 1 + [8] * 2,

        "Parch": [0] * 324 + [1] * 52 + [2] * 33
        + [3] * 3 + [4] * 2 + [5] * 1 + [6] * 1 + [9] * 2,
    })

    report_data = {
        "metrics": [
            {
                "metric_name": "DriftedColumnsCount",
                "config": {
                    "drift_share": 0.5,
                    "method": "psi",
                    "threshold": 0.1,
                },
                "value": {
                    "count": 2.0,
                    "share": 1.0,
                },
            },
            {
                "metric_name": "ValueDrift(column=SibSp)",
                "config": {
                    "column": "SibSp",
                    "method": "psi",
                    "threshold": 0.1,
                },
                "value": 12.02,
            },
            {
                "metric_name": "ValueDrift(column=Parch)",
                "config": {
                    "column": "Parch",
                    "method": "psi",
                    "threshold": 0.1,
                },
                "value": 13.81,
            },
        ]
    }

    result = apply_discrete_psi_results(
        report_data=report_data,
        reference_dataframe=reference,
        current_dataframe=current,
        discrete_columns=["SibSp", "Parch"],
    )

    metrics = result["metrics"]

    overall = next(
        metric
        for metric in metrics
        if "DriftedColumnsCount" in metric["metric_name"]
    )

    assert overall["value"]["count"] == 0.0
    assert overall["value"]["share"] == 0.0

    assert metrics[1]["value"] == pytest.approx(
        0.0601775952,
        abs=1e-7,
    )

    assert metrics[2]["value"] == pytest.approx(
        0.0209452734,
        abs=1e-7,
    )

    assert (
        metrics[1]["config"]["method"]
        == "smoothed_categorical_psi"
    )