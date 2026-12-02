
export interface RuntimeSession {
    authenticated: boolean;
    runtime_id: string;
    expires_in: number;
}

export interface PairResponse {
    access_token: string;
    token_type: "bearer";
    expires_in: number;

    refresh_token: string;
    refresh_expires_in: number;

    device_id: string;
    runtime_id: string;
}

export type RuntimeInfo = {
    runtime_id: string;
    service: string;
    version: string;
    environment: string;
    status: string;
};

export type RuntimeConnectionStatus =
    | "disconnected"
    | "connecting"
    | "connected"
    | "error";


const API_BASE_URL = import.meta.env.DEV
    ? ""
    : "http://127.0.0.1:8000";


const ACCESS_TOKEN_KEY =
    "modelops.runtime.access_token";

const REFRESH_TOKEN_KEY =
    "modelops.runtime.refresh_token";


interface LoopbackRequestInit extends RequestInit {
    targetAddressSpace?: "loopback";
}

interface BrowserLockManager {
    request<T>(
        name: string,
        callback: () => Promise<T>,
    ): Promise<T>;
}


let refreshInFlight: Promise<RuntimeSession> | null = null;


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


// =====================================================
// TOKEN STORAGE
// =====================================================

function getAccessToken(): string | null {

    try {
        return sessionStorage.getItem(ACCESS_TOKEN_KEY);
    } catch {
        return null;
    }
}


function getRefreshToken(): string | null {

    try {
        return localStorage.getItem(REFRESH_TOKEN_KEY);
    } catch {
        return null;
    }
}


function saveAccessToken(token: string): void {
    sessionStorage.setItem(ACCESS_TOKEN_KEY, token);
}


function saveRefreshToken(token: string): void {
    localStorage.setItem(REFRESH_TOKEN_KEY, token);
}


function clearAccessToken(): void {
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
}


function clearSavedCredentials(): void {

    clearAccessToken();

    localStorage.removeItem(REFRESH_TOKEN_KEY);
}


export function hasSavedRuntimeSession(): boolean {

    return (
        getAccessToken() !== null ||
        getRefreshToken() !== null
    );
}


// =====================================================
// REFRESH TOKEN ROTATION
// =====================================================

async function performTokenRefresh(): Promise<RuntimeSession> {

    const refreshToken = getRefreshToken();

    if (!refreshToken) {
        throw new Error(
            "No remembered runtime device is available. Pair again.",
        );
    }

    const response = await localRequest(
        "/api/v1/auth/refresh",
        {
            method: "POST",

            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
            },

            body: JSON.stringify({
                refresh_token: refreshToken,
            }),
        },
    );

    if (
        response.status === 401 ||
        response.status === 410
    ) {
        clearSavedCredentials();
    }

    await checkResponse(response);

    const data: PairResponse = await response.json();

    if (
        !data.access_token ||
        !data.refresh_token ||
        data.token_type !== "bearer"
    ) {
        clearSavedCredentials();

        throw new Error(
            "Invalid runtime refresh response.",
        );
    }

    // Save the newly rotated credentials.
    saveAccessToken(data.access_token);
    saveRefreshToken(data.refresh_token);

    return {
        authenticated: true,
        runtime_id: data.runtime_id,
        expires_in: data.expires_in,
    };
}


/**
 * Coordinate refresh-token rotation across browser tabs.
 *
 * The Web Locks API ensures that only one tab rotates the
 * shared localStorage refresh credential at a time.
 */
function refreshSavedRuntimeSession(): Promise<RuntimeSession> {

    if (refreshInFlight) {
        return refreshInFlight;
    }

    const lockManager = typeof navigator !== "undefined"
        ? (
            navigator as Navigator & {
                locks?: BrowserLockManager;
            }
        ).locks
        : undefined;

    const operation = lockManager
        ? lockManager.request(
            "modelops-runtime-refresh",
            performTokenRefresh,
        )
        : performTokenRefresh();

    refreshInFlight = operation.finally(() => {
        refreshInFlight = null;
    });

    return refreshInFlight;
}


// =====================================================
// INITIAL PAIRING
// =====================================================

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

    if (
        !data.access_token ||
        !data.refresh_token ||
        data.token_type !== "bearer"
    ) {
        throw new Error(
            "Invalid authentication response.",
        );
    }

    saveAccessToken(data.access_token);
    saveRefreshToken(data.refresh_token);

    return data;
}


// =====================================================
// RESTORE OR REFRESH SAVED SESSION
// =====================================================

export async function restoreRuntimeSession(): Promise<RuntimeSession> {

    if (getRefreshToken()) {
        return refreshSavedRuntimeSession();
    }

    // Backward compatibility for an older session that has
    // an access token but no remembered-device credential.
    const token = getAccessToken();

    if (!token) {
        throw new Error(
            "No saved runtime session found.",
        );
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


// =====================================================
// AUTHENTICATED REQUEST
// =====================================================

export async function authenticatedRuntimeFetch(
    path: string,
    options: RequestInit = {},
): Promise<Response> {

    let token = getAccessToken();

    // A page reload clears sessionStorage, but the remembered
    // refresh credential is retained in localStorage.
    if (!token && getRefreshToken()) {

        await refreshSavedRuntimeSession();

        token = getAccessToken();
    }

    if (!token) {

        throw new Error(
            "Runtime authentication required. Please pair again.",
        );
    }


    async function executeRequest(
        accessToken: string,
    ): Promise<Response> {

        const headers = new Headers(options.headers);

        headers.set(
            "Authorization",
            `Bearer ${accessToken}`,
        );

        return localRequest(
            path,
            {
                ...options,
                headers,
            },
        );
    }


    let response = await executeRequest(token);


    // The API may have restarted, or the access token may have
    // expired. Automatically refresh and retry once.
    if (
        response.status === 401 &&
        getRefreshToken()
    ) {

        await refreshSavedRuntimeSession();

        token = getAccessToken();

        if (!token) {
            clearSavedCredentials();

            throw new Error(
                "Runtime authentication could not be restored. Pair again.",
            );
        }

        response = await executeRequest(token);
    }


    if (response.status === 401) {
        clearAccessToken();
    }

    await checkResponse(response);

    return response;
}


// =====================================================
// RUNTIME INFORMATION
// =====================================================

export async function getRuntimeInfo(): Promise<RuntimeInfo> {

    const response = await authenticatedRuntimeFetch(
        "/api/v1/runtime/info",
        {
            method: "GET",

            headers: {
                Accept: "application/json",
            },
        },
    );

    return response.json();
}

// =====================================================
// DISCONNECT / FORGET REMEMBERED DEVICE
// =====================================================

/**
 * Temporarily disconnect the browser from the runtime.
 *
 * Revokes the current access session but preserves the
 * remembered-device refresh token for future reconnection.
 */
export async function disconnectRuntime(): Promise<void> {

    const response = await authenticatedRuntimeFetch(
        "/api/v1/auth/disconnect",
        {
            method: "POST",

            headers: {
                Accept: "application/json",
            },
        },
    );

    await response.json();

    // Keep the refresh token so this browser can reconnect.
    clearAccessToken();
}


/**
 * Permanently forget this browser.
 *
 * Revokes both the access session and remembered device.
 */
export async function forgetRuntimeDevice(): Promise<void> {

    const refreshToken = getRefreshToken();

    const response = await authenticatedRuntimeFetch(
        "/api/v1/auth/disconnect",
        {
            method: "POST",

            headers: {
                Accept: "application/json",

                ...(refreshToken
                    ? {
                        "Content-Type": "application/json",
                    }
                    : {}),
            },

            body: refreshToken
                ? JSON.stringify({
                    refresh_token: refreshToken,
                })
                : undefined,
        },
    );

    await response.json();

    // Permanently remove both credentials.
    clearSavedCredentials();
}