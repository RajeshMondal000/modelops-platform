
import {
    authenticatedRuntimeFetch,
} from "./runtime/client";


export type ModelName =
    | "logistic_regression"
    | "linear_regression"
    | "decision_tree"
    | "random_forest"
    | "extra_trees";


export type SelectionMetric =
    | "accuracy"
    | "precision_weighted"
    | "recall_weighted"
    | "f1_weighted"
    | "mae"
    | "rmse"
    | "r2";


export interface TrainingRequest {
    model_names: ModelName[];
    cv_folds: number;
    random_state: number;
    selection_metric: SelectionMetric;
}


export interface MetricSummary {
    mean: number;
    std: number;
}


export interface CandidateResult {
    model_name: ModelName;
    status: string;
    cv_metrics?: Record<string, MetricSummary>;
    selection_score?: number;
    mlflow_run_id?: string | null;
    error?: string;
}


export interface TrainingResults {
    task_type: string;
    selection_metric: string;
    cv_folds: number;

    candidate_results: CandidateResult[];

    best_model_name: string;
    best_cv_metrics: Record<string, MetricSummary>;

    test_metrics: Record<string, number>;

    feature_count: number;
    train_rows: number;
    test_rows: number;

    mlflow_run_id: string;
    model_uri: string;
}


export interface TrainingRun {
    id: string;
    preprocessing_run_id: string;

    status: "queued" | "running" | "completed" | "failed" | string;

    config: TrainingRequest;

    results: TrainingResults | null;

    mlflow_run_id: string | null;
    best_model_name: string | null;
    model_uri: string | null;

    error_message: string | null;

    created_at: string;
    started_at: string | null;
    completed_at: string | null;
}


export interface TrainingRunList {
    items: TrainingRun[];
    total: number;
    offset: number;
    limit: number;
}


export async function createTrainingRun(
    preprocessingRunId: string,
    config: TrainingRequest,
): Promise<TrainingRun> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/training/preprocessing-runs/${encodeURIComponent(preprocessingRunId)}/train`,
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


export async function listTrainingRuns(
    offset = 0,
    limit = 50,
): Promise<TrainingRunList> {

    const query = new URLSearchParams({
        offset: String(offset),
        limit: String(limit),
    });

    const response = await authenticatedRuntimeFetch(
        `/api/v1/training/runs?${query}`,
        {
            method: "GET",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


export async function getTrainingRun(
    trainingRunId: string,
): Promise<TrainingRun> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/training/runs/${encodeURIComponent(trainingRunId)}`,
        {
            method: "GET",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


export interface TrainingRunDeleteResponse {
    success: boolean;
    training_run_id: string;
    mlflow_runs_marked_deleted: boolean;
    message: string;
}


export async function deleteTrainingRun(
    trainingRunId: string,
): Promise<TrainingRunDeleteResponse> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/training/runs/${encodeURIComponent(trainingRunId)}`,
        {
            method: "DELETE",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}
