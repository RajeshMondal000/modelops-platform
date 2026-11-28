
import {
    authenticatedRuntimeFetch,
} from "./runtime/client";


export interface Dataset {
    id: string;
    filename: string;
    file_format: string;
    size_bytes: number;
    sha256: string;
    row_count: number;
    columns: string[];
    created_at: string;
}


export interface DatasetList {
    items: Dataset[];
    total: number;
    offset: number;
    limit: number;
}


export interface DatasetPreview {
    dataset_id: string;
    filename: string;
    columns: string[];
    rows: string[][];
    total_rows: number;
    returned_rows: number;
    has_more: boolean;
}


export async function listDatasets(
    offset = 0,
    limit = 50,
): Promise<DatasetList> {

    const query = new URLSearchParams({
        offset: String(offset),
        limit: String(limit),
    });

    const response = await authenticatedRuntimeFetch(
        `/api/v1/datasets?${query.toString()}`,
        {
            method: "GET",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


export async function uploadDataset(
    file: File,
): Promise<Dataset> {

    const formData = new FormData();

    formData.append("file", file);

    const response = await authenticatedRuntimeFetch(
        "/api/v1/datasets/upload",
        {
            method: "POST",
            headers: {
                Accept: "application/json",
            },
            body: formData,
        },
    );

    return response.json();
}


export async function previewDataset(
    datasetId: string,
    limit = 20,
): Promise<DatasetPreview> {

    const query = new URLSearchParams({
        limit: String(limit),
    });

    const response = await authenticatedRuntimeFetch(
        `/api/v1/datasets/${encodeURIComponent(datasetId)}/preview?${query}`,
        {
            method: "GET",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


export async function deleteDataset(
    datasetId: string,
): Promise<void> {

    await authenticatedRuntimeFetch(
        `/api/v1/datasets/${encodeURIComponent(datasetId)}`,
        {
            method: "DELETE",
            headers: {
                Accept: "application/json",
            },
        },
    );
}



export interface NumericStatistics {
    minimum: number;
    maximum: number;
    mean: number;
    median: number;
    standard_deviation: number;
    median_is_approximate: boolean;
}

export interface TopValue {
    value: string;
    count: number;
}

export interface ColumnProfile {
    name: string;
    inferred_type: string;
    total_count: number;
    non_null_count: number;
    missing_count: number;
    missing_percentage: number;
    unique_count: number;
    unique_count_is_exact: boolean;
    is_constant: boolean;
    numeric_stats: NumericStatistics | null;
    top_values: TopValue[];
}

export interface DatasetQualitySummary {
    columns_with_missing_values: string[];
    high_missing_columns: string[];
    empty_columns: string[];
    constant_columns: string[];
}

export interface DatasetProfile {
    dataset_id: string;
    filename: string;
    row_count: number;
    column_count: number;
    total_cells: number;
    missing_cells: number;
    missing_percentage: number;
    rows_with_missing_values: number;
    rows_with_missing_percentage: number;
    columns: ColumnProfile[];
    quality_summary: DatasetQualitySummary;
}


export async function getDatasetProfile(
    datasetId: string,
): Promise<DatasetProfile> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/datasets/${encodeURIComponent(datasetId)}/profile`,
        {
            method: "GET",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}

