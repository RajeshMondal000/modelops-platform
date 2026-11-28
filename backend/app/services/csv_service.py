
import csv
from pathlib import Path


def inspect_csv(path: Path) -> tuple[list[str], int]:
    """
    Validate a comma-separated UTF-8 CSV file.

    Returns:
        (column_names, number_of_data_rows)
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
                raise ValueError(
                    "Every CSV column must have a non-empty name."
                )

            normalized = [column.casefold() for column in columns]

            if len(normalized) != len(set(normalized)):
                raise ValueError(
                    "Duplicate CSV column names are not supported."
                )

            row_count = 0

            for row in reader:

                # Ignore completely blank lines.
                if not row or all(not value.strip() for value in row):
                    continue

                if len(row) != len(columns):
                    raise ValueError(
                        f"CSV row {reader.line_num} has {len(row)} "
                        f"fields; expected {len(columns)}."
                    )

                row_count += 1

            if row_count == 0:
                raise ValueError(
                    "The CSV must contain at least one data row."
                )

            return columns, row_count

    except UnicodeDecodeError as exc:
        raise ValueError(
            "Only UTF-8 encoded CSV files are supported."
        ) from exc

    except csv.Error as exc:
        raise ValueError(
            f"Invalid CSV structure: {exc}"
        ) from exc


def read_csv_preview(
    path: Path,
    limit: int = 20,
) -> list[list[str]]:

    rows: list[list[str]] = []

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

        # Skip the header.
        next(reader, None)

        for row in reader:

            if not row or all(not value.strip() for value in row):
                continue

            rows.append(row)

            if len(rows) >= limit:
                break

    return rows
