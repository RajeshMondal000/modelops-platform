
import {
    authenticatedRuntimeFetch,
} from "./runtime/client";


export interface DriftColumnResult {
    drift_score: number;
    threshold: number;
    method: string;
    drift_detected: boolean;
}


export interface MonitoringReport {
    id: string;
    model_name: string;
    model_version: string;
    lookback_days: number;

    reference_rows: number;
    current_rows: number;

    total_columns: number;
    drifted_columns_count: number;
    drift_share: number;

    drift_detected: boolean;
    prediction_drift_detected: boolean;

    drifted_columns: string[];

    column_results: Record<string, DriftColumnResult>;

    window_start: string;
    window_end: string;
    generated_at: string;

    report_data?: Record<string, unknown>;
}


export interface MonitoringReportList {
    items: MonitoringReport[];
    total: number;
}


export interface ReferenceBaselineResponse {
    created: boolean;
    model_name: string;
    version: string;

    reference_artifact_uri?: string;
    reference_artifact_sha256?: string;
    reference_rows: number;
    reference_columns?: number;

    reference_dataset_id?: string;
    reference_dataset_role?: string;
    message?: string;
}


/**
 * Create a monitoring reference baseline for a registered model version.
 *
 * The backend creates the baseline from its held-out test partition.
 * Existing baselines are immutable and the endpoint is idempotent.
 */
export async function createReferenceBaseline(
    modelName: string,
    version: number,
): Promise<ReferenceBaselineResponse> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/monitoring/models/${encodeURIComponent(modelName)}/versions/${version}/baseline`,
        {
            method: "POST",

            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


/**
 * Run a new drift analysis.
 */
export async function runDriftAnalysis(
    modelName: string,
    version: number,
    lookbackDays: number = 7,
): Promise<MonitoringReport> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/monitoring/models/${encodeURIComponent(modelName)}/versions/${version}/drift?lookback_days=${lookbackDays}`,
        {
            method: "POST",

            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


/**
 * Retrieve historical monitoring reports.
 */
export async function listMonitoringReports(
    modelName: string,
    version: number,
    limit: number = 50,
): Promise<MonitoringReportList> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/monitoring/models/${encodeURIComponent(modelName)}/versions/${version}/reports?limit=${limit}`,
        {
            method: "GET",

            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


/**
 * Retrieve complete details of a monitoring report.
 */
export async function getMonitoringReport(
    reportId: string,
): Promise<MonitoringReport> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/monitoring/reports/${encodeURIComponent(reportId)}`,
        {
            method: "GET",

            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}

export async function deleteMonitoringReport(
    reportId: string,
): Promise<{ success: boolean; report_id: string }> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/monitoring/reports/${encodeURIComponent(reportId)}`,
        {
            method: "DELETE",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


export async function clearMonitoringReportsForVersion(
    modelName: string,
    version: number,
): Promise<{
    success: boolean;
    deleted_reports: number;
}> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/monitoring/models/${encodeURIComponent(modelName)}/versions/${version}/reports`,
        {
            method: "DELETE",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}
