
export interface RuntimeSession {
    authenticated: boolean;
    runtime_id: string;
    expires_in: number;
}

export interface PairResponse {
    access_token: string;
    token_type: "bearer";
    expires_in: number;
    runtime_id: string;
}

export interface RuntimeInfo {
    runtime_id: string;
    service: string;
    version: string;
    environment: string;
    status: string;
}

export type RuntimeConnectionStatus =
    | "disconnected"
    | "connecting"
    | "connected"
    | "error";


const API_BASE_URL = import.meta.env.DEV
    ? ""
    : "http://127.0.0.1:8000";

const TOKEN_KEY = "modelops.runtime.access_token";


interface LoopbackRequestInit extends RequestInit {
    targetAddressSpace?: "loopback";
}


/**
 * All requests to the local runtime pass through this helper.
 *
 * targetAddressSpace informs supporting browsers that the target
 * is a loopback address.
 */
async function localRequest(
    path: string,
    options: RequestInit = {},
): Promise<Response> {

    const request = new Request(
        `${API_BASE_URL}${path}`,
        {
            ...options,
            credentials: "omit",
            cache: "no-store",
            mode: "cors",
            targetAddressSpace: "loopback",
        } as LoopbackRequestInit,
    );

    return fetch(request);
}


async function checkResponse(
    response: Response,
): Promise<void> {

    if (response.ok) return;

    let message = `Request failed with HTTP ${response.status}.`;

    try {
        const data = await response.json();

        if (typeof data.detail === "string") {
            message = data.detail;
        }

    } catch {
        // Keep the default HTTP error.
    }

    throw new Error(message);
}


function getAccessToken(): string | null {

    try {
        return sessionStorage.getItem(TOKEN_KEY);
    } catch {
        return null;
    }
}


function saveAccessToken(token: string): void {

    sessionStorage.setItem(TOKEN_KEY, token);
}


function clearAccessToken(): void {

    sessionStorage.removeItem(TOKEN_KEY);
}


export function hasSavedRuntimeSession(): boolean {
    return getAccessToken() !== null;
}


/**
 * Pair the browser with the local ModelOps runtime.
 */
export async function pairWithLocalRuntime(
    pairingCode: string,
): Promise<PairResponse> {

    if (!pairingCode.trim()) {
        throw new Error("Enter your runtime pairing code.");
    }

    const response = await localRequest(
        "/api/v1/auth/pair",
        {
            method: "POST",

            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
            },

            body: JSON.stringify({
                pairing_code: pairingCode.trim(),
            }),
        },
    );

    await checkResponse(response);

    const data: PairResponse = await response.json();

    if (!data.access_token || data.token_type !== "bearer") {
        throw new Error("Invalid authentication response.");
    }

    saveAccessToken(data.access_token);

    return data;
}


/**
 * Restore a saved browser session after page refresh.
 */
export async function restoreRuntimeSession(): Promise<RuntimeSession> {

    const token = getAccessToken();

    if (!token) {
        throw new Error("No saved runtime session found.");
    }

    const response = await localRequest(
        "/api/v1/auth/session",
        {
            method: "GET",

            headers: {
                Accept: "application/json",
                Authorization: `Bearer ${token}`,
            },
        },
    );

    if (response.status === 401) {
        clearAccessToken();
    }

    await checkResponse(response);

    return response.json();
}


/**
 * Obtain authenticated runtime information.
 */
export async function getRuntimeInfo(): Promise<RuntimeInfo> {

    const token = getAccessToken();

    if (!token) {
        throw new Error("Runtime authentication required.");
    }

    const response = await localRequest(
        "/api/v1/runtime/info",
        {
            method: "GET",

            headers: {
                Accept: "application/json",
                Authorization: `Bearer ${token}`,
            },
        },
    );

    if (response.status === 401) {
        clearAccessToken();
    }

    await checkResponse(response);

    return response.json();
}


/**
 * Disconnect and revoke the current runtime session.
 */
export async function disconnectRuntime(): Promise<void> {

    const token = getAccessToken();

    if (!token) return;

    try {

        const response = await localRequest(
            "/api/v1/auth/disconnect",
            {
                method: "POST",

                headers: {
                    Authorization: `Bearer ${token}`,
                },
            },
        );

        if (!response.ok && response.status !== 401) {
            await checkResponse(response);
        }

    } finally {
        clearAccessToken();
    }
}



/**
 * Make an authenticated request to the local runtime.
 * The caller receives a checked Response object.
 */
export async function authenticatedRuntimeFetch(
    path: string,
    options: RequestInit = {},
): Promise<Response> {

    const token = getAccessToken();

    if (!token) {
        throw new Error(
            "Runtime authentication required. Please connect again."
        );
    }

    const headers = new Headers(options.headers);

    headers.set(
        "Authorization",
        `Bearer ${token}`,
    );

    const response = await localRequest(
        path,
        {
            ...options,
            headers,
        },
    );

    await checkResponse(response);

    return response;
}
