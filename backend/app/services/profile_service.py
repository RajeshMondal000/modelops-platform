
import csv
import math
import random

from collections import Counter
from datetime import date, datetime
from pathlib import Path
from statistics import median


MISSING_TOKENS = {
    "",
    "na",
    "n/a",
    "nan",
    "null",
    "none",
    "<na>",
    "nat",
}

BOOLEAN_TOKENS = {
    "true",
    "false",
    "yes",
    "no",
    "y",
    "n",
    "t",
    "f",
}


def is_missing(value: str) -> bool:
    return value.strip().casefold() in MISSING_TOKENS


def is_datetime(value: str) -> bool:
    value = value.strip()

    try:
        datetime.fromisoformat(
            value.replace("Z", "+00:00")
        )
        return True
    except ValueError:
        pass

    try:
        date.fromisoformat(value)
        return True
    except ValueError:
        return False


class ColumnAccumulator:

    def __init__(
        self,
        name: str,
        unique_limit: int,
        sample_limit: int,
    ):
        self.name = name
        self.unique_limit = unique_limit
        self.sample_limit = sample_limit

        self.total_count = 0
        self.missing_count = 0
        self.non_null_count = 0

        # Bounded exact unique-value tracking.
        self.value_counts: Counter[str] = Counter()
        self.unique_count_is_exact = True

        # Type inference flags.
        self.numeric_possible = True
        self.integer_possible = True
        self.boolean_possible = True
        self.datetime_possible = True

        # Online numeric statistics (Welford's algorithm).
        self.numeric_count = 0
        self.mean = 0.0
        self.m2 = 0.0
        self.minimum: float | None = None
        self.maximum: float | None = None

        # Bounded reservoir sample for median estimation.
        self.numeric_sample: list[float] = []
        self.random = random.Random(42)

    def update(self, raw_value: str) -> bool:

        self.total_count += 1

        value = raw_value.strip()

        if is_missing(value):
            self.missing_count += 1
            return True

        self.non_null_count += 1

        # Track exact cardinality until the configured limit.
        if self.unique_count_is_exact:

            if value in self.value_counts:
                self.value_counts[value] += 1

            else:
                self.value_counts[value] = 1

                if len(self.value_counts) > self.unique_limit:
                    self.unique_count_is_exact = False
                    self.value_counts.clear()

        # Boolean inference.
        if value.casefold() not in BOOLEAN_TOKENS:
            self.boolean_possible = False

        # Numeric inference and statistics.
        try:
            number = float(value)

            if not math.isfinite(number):
                raise ValueError("Non-finite numeric value")

        except ValueError:
            self.numeric_possible = False

        else:

            try:
                int(value)
            except ValueError:
                self.integer_possible = False

            self._update_numeric_statistics(number)

        # Datetime inference.
        if not is_datetime(value):
            self.datetime_possible = False

        return False

    def _update_numeric_statistics(self, number: float):

        self.numeric_count += 1

        delta = number - self.mean
        self.mean += delta / self.numeric_count
        delta2 = number - self.mean

        self.m2 += delta * delta2

        if self.minimum is None or number < self.minimum:
            self.minimum = number

        if self.maximum is None or number > self.maximum:
            self.maximum = number

        # Reservoir sampling avoids retaining every numeric value.
        if len(self.numeric_sample) < self.sample_limit:
            self.numeric_sample.append(number)

        else:
            position = self.random.randrange(
                self.numeric_count
            )

            if position < self.sample_limit:
                self.numeric_sample[position] = number

    def inferred_type(self) -> str:

        if self.non_null_count == 0:
            return "empty"

        if self.boolean_possible:
            return "boolean"

        if self.numeric_possible:
            return (
                "integer"
                if self.integer_possible
                else "float"
            )

        if self.datetime_possible:
            return "datetime"

        if (
            self.unique_count_is_exact
            and len(self.value_counts) <= 50
        ):
            return "categorical"

        return "text"

    def unique_count(self) -> int:

        if self.unique_count_is_exact:
            return len(self.value_counts)

        # Lower bound, not an exact cardinality estimate.
        return self.unique_limit + 1

    def numeric_stats(self) -> dict | None:

        if (
            self.inferred_type() not in {"integer", "float"}
            or self.numeric_count == 0
        ):
            return None

        population_variance = (
            self.m2 / self.numeric_count
        )

        approximate_median = (
            self.numeric_count > len(self.numeric_sample)
        )

        return {
            "minimum": self.minimum,
            "maximum": self.maximum,
            "mean": self.mean,
            "median": median(self.numeric_sample),
            "standard_deviation": math.sqrt(
                max(0.0, population_variance)
            ),
            "median_is_approximate": approximate_median,
        }

    def top_values(self) -> list[dict]:

        if not self.unique_count_is_exact:
            return []

        if self.inferred_type() not in {
            "categorical",
            "boolean",
        }:
            return []

        return [
            {
                "value": value,
                "count": count,
            }
            for value, count in self.value_counts.most_common(5)
        ]

    def as_dict(self) -> dict:

        missing_percentage = (
            self.missing_count / self.total_count * 100
            if self.total_count
            else 0.0
        )

        unique_count = self.unique_count()

        return {
            "name": self.name,
            "inferred_type": self.inferred_type(),
            "total_count": self.total_count,
            "non_null_count": self.non_null_count,
            "missing_count": self.missing_count,
            "missing_percentage": missing_percentage,
            "unique_count": unique_count,
            "unique_count_is_exact": self.unique_count_is_exact,
            "is_constant": (
                self.unique_count_is_exact
                and unique_count == 1
            ),
            "numeric_stats": self.numeric_stats(),
            "top_values": self.top_values(),
        }


def profile_csv(
    path: Path,
    dataset_id: str,
    filename: str,
) -> dict:
    """
    Generate a bounded-memory profile of a UTF-8 CSV file.

    Numeric median is exact when all values fit in the
    reservoir sample; otherwise it is estimated from the sample.
    Unique counts become lower bounds after the memory limit.
    """

    try:
        with path.open(
            "r",
            encoding="utf-8-sig",
            newline="",
        ) as stream:

            reader = csv.reader(
                stream,
                delimiter=",",
                strict=True,
            )

            headers = next(reader, None)

            if not headers:
                raise ValueError("The CSV file is empty.")

            columns = [header.strip() for header in headers]

            if any(not column for column in columns):
                raise ValueError("CSV contains an empty column name.")

            normalized = [column.casefold() for column in columns]

            if len(normalized) != len(set(normalized)):
                raise ValueError("CSV contains duplicate column names.")

            column_count = len(columns)

            # Bound memory across all columns.
            unique_limit = max(
                25,
                min(5000, 100_000 // column_count),
            )

            sample_limit = max(
                50,
                min(2000, 25_000 // column_count),
            )

            accumulators = [
                ColumnAccumulator(
                    name=column,
                    unique_limit=unique_limit,
                    sample_limit=sample_limit,
                )
                for column in columns
            ]

            row_count = 0
            rows_with_missing = 0

            for row in reader:

                if (
                    not row
                    or all(not value.strip() for value in row)
                ):
                    continue

                if len(row) != column_count:
                    raise ValueError(
                        f"CSV row {reader.line_num} has "
                        f"{len(row)} fields; expected {column_count}."
                    )

                row_count += 1
                row_has_missing = False

                for accumulator, value in zip(
                    accumulators,
                    row,
                ):
                    if accumulator.update(value):
                        row_has_missing = True

                if row_has_missing:
                    rows_with_missing += 1

            if row_count == 0:
                raise ValueError(
                    "The CSV contains no data rows."
                )

    except UnicodeDecodeError as exc:
        raise ValueError(
            "Only UTF-8 encoded CSV files are supported."
        ) from exc

    except csv.Error as exc:
        raise ValueError(
            f"Invalid CSV structure: {exc}"
        ) from exc

    column_profiles = [
        accumulator.as_dict()
        for accumulator in accumulators
    ]

    total_cells = row_count * column_count

    missing_cells = sum(
        item["missing_count"]
        for item in column_profiles
    )

    missing_percentage = (
        missing_cells / total_cells * 100
        if total_cells
        else 0.0
    )

    rows_with_missing_percentage = (
        rows_with_missing / row_count * 100
        if row_count
        else 0.0
    )

    columns_with_missing = [
        item["name"]
        for item in column_profiles
        if item["missing_count"] > 0
    ]

    high_missing_columns = [
        item["name"]
        for item in column_profiles
        if item["missing_percentage"] >= 50
    ]

    empty_columns = [
        item["name"]
        for item in column_profiles
        if item["inferred_type"] == "empty"
    ]

    constant_columns = [
        item["name"]
        for item in column_profiles
        if item["is_constant"]
    ]

    return {
        "dataset_id": dataset_id,
        "filename": filename,
        "row_count": row_count,
        "column_count": column_count,
        "total_cells": total_cells,
        "missing_cells": missing_cells,
        "missing_percentage": missing_percentage,
        "rows_with_missing_values": rows_with_missing,
        "rows_with_missing_percentage": rows_with_missing_percentage,
        "columns": column_profiles,
        "quality_summary": {
            "columns_with_missing_values": columns_with_missing,
            "high_missing_columns": high_missing_columns,
            "empty_columns": empty_columns,
            "constant_columns": constant_columns,
        },
    }
