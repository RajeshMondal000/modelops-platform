import {
    authenticatedRuntimeFetch,
} from "./runtime/client";


export interface InferenceTelemetrySummary {
    model_name: string;
    model_version: string;

    batch_count: number;
    record_count: number;

    oldest_created_at: string | null;
    newest_created_at: string | null;

    retention_days: number;
}


export interface TelemetryDeleteResponse {
    success: boolean;

    deleted_batches: number;
    deleted_records: number;

    message: string;
}


export async function getInferenceTelemetrySummary(
    modelName: string,
    version: number,
): Promise<InferenceTelemetrySummary> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/inference/models/${encodeURIComponent(modelName)}/versions/${version}/telemetry`,
        {
            method: "GET",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


export async function deleteInferenceTelemetryForVersion(
    modelName: string,
    version: number,
): Promise<TelemetryDeleteResponse> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/inference/models/${encodeURIComponent(modelName)}/versions/${version}/telemetry`,
        {
            method: "DELETE",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


export async function deleteExpiredInferenceTelemetry(
    olderThanDays: number,
): Promise<TelemetryDeleteResponse> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/inference/telemetry/retention?older_than_days=${olderThanDays}`,
        {
            method: "DELETE",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}