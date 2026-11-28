
from pydantic import BaseModel


class NumericStatistics(BaseModel):
    minimum: float
    maximum: float
    mean: float
    median: float
    standard_deviation: float
    median_is_approximate: bool


class TopValue(BaseModel):
    value: str
    count: int


class ColumnProfile(BaseModel):
    name: str
    inferred_type: str
    total_count: int
    non_null_count: int
    missing_count: int
    missing_percentage: float
    unique_count: int
    unique_count_is_exact: bool
    is_constant: bool
    numeric_stats: NumericStatistics | None
    top_values: list[TopValue]


class QualitySummary(BaseModel):
    columns_with_missing_values: list[str]
    high_missing_columns: list[str]
    empty_columns: list[str]
    constant_columns: list[str]


class DatasetProfile(BaseModel):
    dataset_id: str
    filename: str
    row_count: int
    column_count: int
    total_cells: int
    missing_cells: int
    missing_percentage: float
    rows_with_missing_values: int
    rows_with_missing_percentage: float
    columns: list[ColumnProfile]
    quality_summary: QualitySummary
