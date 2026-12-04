import {
    authenticatedRuntimeFetch,
} from "./runtime/client";


export type DeploymentEnvironment =
    | "development"
    | "staging"
    | "production";


export type DeploymentStatus =
    | "configured"
    | "starting"
    | "running"
    | "stopping"
    | "stopped"
    | "failed";

export type DeploymentResourceProfile =
    | "small"
    | "standard"
    | "large";

export interface Deployment {
    id: string;
    name: string;

    model_name: string;
    model_version: string;

    model_uri: string;
    mlflow_run_id: string | null;

    environment: DeploymentEnvironment;
    status: DeploymentStatus;

    description: string | null;

    created_at: string;
    updated_at: string;
    started_at: string | null;
    stopped_at: string | null;

    last_error: string | null;
    endpoint_path: string | null;

    resource_profile: DeploymentResourceProfile;
}


export interface DeploymentListResponse {
    items: Deployment[];
    total: number;
    offset: number;
    limit: number;
}


export interface CreateDeploymentRequest {
    name: string;
    model_name: string;
    model_version: number;
    environment: DeploymentEnvironment;
    description?: string;
    resource_profile: DeploymentResourceProfile;
}


export interface DeploymentHealth {
    deployment_id: string;
    status: DeploymentStatus;
    ready: boolean;
    endpoint_path: string | null;
}

export interface DeploymentMetrics {
    deployment_id: string;
    deployment_status: DeploymentStatus;

    available: boolean;

    sampled_at: string | null;
    runtime_state: string | null;
    health: string | null;
    ready: boolean;

    resource_profile: DeploymentResourceProfile;

    cpu_percent: number | null;

    memory_usage_bytes: number | null;
    memory_limit_bytes: number | null;
    memory_percent: number | null;

    pids_current: number | null;
    pids_limit: number | null;

    network_rx_bytes: number | null;
    network_tx_bytes: number | null;
    container_name: string | null;
    container_id: string | null;
    image: string | null;

    container_created_at: string | null;
    container_started_at: string | null;
    container_exit_code: number | null;

    cpu_limit_nanos: number | null;
}


export interface DeploymentLogs {
    deployment_id: string;
    deployment_status: DeploymentStatus;

    available: boolean;
    tail: number;

    logs: string;
    truncated: boolean;

    retrieved_at: string | null;
}


export interface DeploymentPrediction {
    model_name: string;
    version: string;
    alias: string | null;

    task_type: string;
    target_column: string;

    rows_predicted: number;

    deployment_id: string;
    deployment_name: string;

    predictions: {
        prediction: unknown;
        probabilities: Record<string, number> | null;
    }[];
}


async function requestJSON<T>(
    path: string,
    options: RequestInit = {},
): Promise<T> {

    const response = await authenticatedRuntimeFetch(
        path,
        {
            ...options,
            headers: {
                Accept: "application/json",
                ...options.headers,
            },
        },
    );

    return response.json() as Promise<T>;
}


export async function listDeployments(
    filters: {
        status?: DeploymentStatus;
        environment?: DeploymentEnvironment;
        model_name?: string;
        offset?: number;
        limit?: number;
    } = {},
): Promise<DeploymentListResponse> {

    const params = new URLSearchParams();

    if (filters.status) {
        params.set("status", filters.status);
    }

    if (filters.environment) {
        params.set("environment", filters.environment);
    }

    if (filters.model_name) {
        params.set("model_name", filters.model_name);
    }

    params.set("offset", String(filters.offset ?? 0));
    params.set("limit", String(filters.limit ?? 100));

    return requestJSON(
        `/api/v1/deployments?${params.toString()}`,
    );
}


export async function createDeployment(
    payload: CreateDeploymentRequest,
): Promise<Deployment> {

    return requestJSON(
        "/api/v1/deployments",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
        },
    );
}


export async function startDeployment(
    deploymentId: string,
): Promise<Deployment> {

    return requestJSON(
        `/api/v1/deployments/${encodeURIComponent(deploymentId)}/start`,
        { method: "POST" },
    );
}


export async function restartDeployment(
    deploymentId: string,
): Promise<Deployment> {

    return requestJSON(
        `/api/v1/deployments/${encodeURIComponent(deploymentId)}/restart`,
        { method: "POST" },
    );
}


export async function stopDeployment(
    deploymentId: string,
): Promise<Deployment> {

    return requestJSON(
        `/api/v1/deployments/${encodeURIComponent(deploymentId)}/stop`,
        { method: "POST" },
    );
}


export async function deleteDeployment(
    deploymentId: string,
): Promise<{
    success: boolean;
    deployment_id: string;
    message: string;
}> {

    return requestJSON(
        `/api/v1/deployments/${encodeURIComponent(deploymentId)}`,
        { method: "DELETE" },
    );
}


export async function getDeploymentHealth(
    deploymentId: string,
): Promise<DeploymentHealth> {

    return requestJSON(
        `/api/v1/deployments/${encodeURIComponent(deploymentId)}/health`,
    );
}

export async function getDeploymentMetrics(
    deploymentId: string,
): Promise<DeploymentMetrics> {
    return requestJSON(
        `/api/v1/deployments/${encodeURIComponent(deploymentId)}/metrics`,
    );
}


export async function getDeploymentLogs(
    deploymentId: string,
    tail: number = 200,
): Promise<DeploymentLogs> {
    const params = new URLSearchParams({
        tail: String(tail),
    });

    return requestJSON(
        `/api/v1/deployments/${encodeURIComponent(deploymentId)}/logs?${params.toString()}`,
    );
}

export async function predictWithDeployment(
    deploymentId: string,
    records: Record<string, unknown>[],
): Promise<DeploymentPrediction> {

    return requestJSON(
        `/api/v1/deployments/${encodeURIComponent(deploymentId)}/predict`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ records }),
        },
    );
}