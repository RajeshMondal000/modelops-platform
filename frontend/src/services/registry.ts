import {
    authenticatedRuntimeFetch,
} from "./runtime/client";


export interface ModelVersion {
    name: string;
    version: string;
    status: string;
    source: string;
    run_id: string;
    description: string;
    tags: Record<string, string>;
    aliases: string[];
    creation_timestamp: number;
    last_updated_timestamp: number;
}


export interface RegisteredModel {
    name: string;
    description: string | null;
    tags: Record<string, string>;
    aliases: Record<string, string>;
    versions: ModelVersion[];
}


export interface RegisteredModelList {
    items: RegisteredModel[];
}


export interface RegisterModelRequest {
    training_run_id: string;
    name: string;
    description?: string;
}


export interface PredictionItem {
    prediction: unknown;
    probabilities: Record<string, number> | null;
}


export interface PredictionResponse {
    model_name: string;
    version: string;
    alias: string | null;
    task_type: string;
    target_column: string;
    rows_predicted: number;
    predictions: PredictionItem[];
}


export type PredictionRequest =
    | {
        records: Record<string, unknown>[];
        version: number;
        alias?: never;
    }
    | {
        records: Record<string, unknown>[];
        alias: string;
        version?: never;
    };


export async function listRegisteredModels(): Promise<RegisteredModelList> {

    const response = await authenticatedRuntimeFetch(
        "/api/v1/registry/models",
        {
            method: "GET",

            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


export async function registerModel(
    payload: RegisterModelRequest,
): Promise<ModelVersion> {

    const response = await authenticatedRuntimeFetch(
        "/api/v1/registry/register",
        {
            method: "POST",

            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
            },

            body: JSON.stringify(payload),
        },
    );

    return response.json();
}


export async function setModelAlias(
    modelName: string,
    version: number,
    alias: string,
): Promise<ModelVersion> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/registry/models/${encodeURIComponent(modelName)}/aliases`,
        {
            method: "POST",

            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
            },

            body: JSON.stringify({
                version,
                alias,
            }),
        },
    );

    return response.json();
}


export async function deleteModelAlias(
    modelName: string,
    alias: string,
): Promise<{ success: boolean; model_name: string; alias: string }> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/registry/models/${encodeURIComponent(modelName)}/aliases/${encodeURIComponent(alias)}`,
        {
            method: "DELETE",

            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


export async function predictWithModel(
    modelName: string,
    payload: PredictionRequest,
): Promise<PredictionResponse> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/inference/models/${encodeURIComponent(modelName)}/predict`,
        {
            method: "POST",

            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
            },

            body: JSON.stringify(payload),
        },
    );

    return response.json();
}

export async function archiveRegisteredModelVersion(
    modelName: string,
    version: number,
): Promise<ModelVersion> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/registry/models/${encodeURIComponent(modelName)}/versions/${version}/archive`,
        {
            method: "POST",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


export async function restoreRegisteredModelVersion(
    modelName: string,
    version: number,
): Promise<ModelVersion> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/registry/models/${encodeURIComponent(modelName)}/versions/${version}/restore`,
        {
            method: "POST",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


export async function deleteRegisteredModelVersion(
    modelName: string,
    version: number,
): Promise<{
    success: boolean;
    model_name: string;
    version: string;
    message: string;
}> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/registry/models/${encodeURIComponent(modelName)}/versions/${version}`,
        {
            method: "DELETE",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}


export async function deleteEmptyRegisteredModel(
    modelName: string,
): Promise<{
    success: boolean;
    model_name: string;
    message: string;
}> {

    const response = await authenticatedRuntimeFetch(
        `/api/v1/registry/models/${encodeURIComponent(modelName)}`,
        {
            method: "DELETE",
            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}