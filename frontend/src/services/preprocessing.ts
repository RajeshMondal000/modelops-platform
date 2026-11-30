
import {
    authenticatedRuntimeFetch,
} from "./runtime/client";

import type { Dataset } from "./datasets";

export type PreprocessingTask =
    | "classification"
    | "regression";

export type ColumnRole =
    | "auto"
    | "numeric"
    | "categorical"
    | "ignore";

export interface PreprocessingRequest {
    target_column: string;
    task_type: PreprocessingTask;
    test_size: number;
    random_state: number;

    ignored_columns: string[];
    numeric_columns: string[];
    categorical_columns: string[];

    numeric_imputation: "mean" | "median" | "constant";
    numeric_fill_value: number;

    categorical_imputation: "most_frequent" | "constant";
    categorical_fill_value: string;

    scaling: "none" | "standard" | "minmax" | "robust";

    drop_duplicates: boolean;
    max_categories: number;
}


export interface PreprocessingRun {
    id: string;
    source_dataset_id: string;

    train_dataset_id: string;
    test_dataset_id: string;

    target_column: string;
    task_type: string;

    rows_before: number;
    duplicate_rows_removed: number;
    missing_target_rows_removed: number;
    rows_after: number;

    train_rows: number;
    test_rows: number;

    dropped_empty_columns: string[];
    feature_columns: string[];

    config: Record<string, unknown>;
    created_at: string;
}


export interface PreprocessingRunList {
    items: PreprocessingRun[];
    total: number;
}


export interface PipelineTransformResponse {
    run_id: string;
    source_dataset_id: string;
    transformed_dataset: Dataset;
    rows_transformed: number;
}




export async function runPreprocessing(
    datasetId: string,
    config: PreprocessingRequest,
): Promise<PreprocessingRun> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/preprocessing/datasets/${encodeURIComponent(datasetId)}/run`,
        {
            method: "POST",

            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
            },

            body: JSON.stringify(config),
        },
    );

    return response.json();
}


export async function listPreprocessingRuns(
    offset = 0,
    limit = 50,
): Promise<PreprocessingRunList> {

    const query = new URLSearchParams({
        offset: String(offset),
        limit: String(limit),
    });

    const response = await authenticatedRuntimeFetch(
        `/api/v1/preprocessing/runs?${query}`,
        {
            method: "GET",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}



export async function applySavedPipeline(
    runId: string,
    datasetId: string,
): Promise<PipelineTransformResponse> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/preprocessing/runs/${encodeURIComponent(runId)}/transform/${encodeURIComponent(datasetId)}`,
        {
            method: "POST",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}



export async function deletePreprocessingRun(
    runId: string,
): Promise<void> {

    await authenticatedRuntimeFetch(
        `/api/v1/preprocessing/runs/${encodeURIComponent(runId)}`,
        {
            method: "DELETE",
            headers: {
                Accept: "application/json",
            },
        },
    );
}
