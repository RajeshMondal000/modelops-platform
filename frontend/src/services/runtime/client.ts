export interface RuntimeHealth {
    status: string;
    service: string;
    version: string;
    environment: string;
}

export type RuntimeConnectionStatus =
    | "disconnected"
    | "connecting"
    | "connected"
    | "error";


const API_BASE_URL = import.meta.env.DEV
    ? ""
    : "http://127.0.0.1:8000";


export async function connectToLocalRuntime(): Promise<RuntimeHealth> {

    const controller = new AbortController();

    const timeoutId = window.setTimeout(() => {
        controller.abort();
    }, 8000);

    try {

        const response = await fetch(
            `${API_BASE_URL}/api/v1/health`,
            {
                method: "GET",

                mode: "cors",

                credentials: "omit",

                cache: "no-store",

                headers: {
                    Accept: "application/json",
                },

                signal: controller.signal,
            }
        );

        if (!response.ok) {
            throw new Error(
                `Runtime returned HTTP ${response.status}.`
            );
        }

        const data: RuntimeHealth = await response.json();

        if (
            data.status !== "healthy" ||
            data.service !== "modelops-runtime"
        ) {
            throw new Error(
                "The service responded, but it is not a valid ModelOps runtime."
            );
        }

        return data;

    } catch (error) {

        if (error instanceof Error && error.name === "AbortError") {
            throw new Error(
                "Connection timed out. Check whether the ModelOps runtime is running."
            );
        }

        if (error instanceof Error && error.message !== "Failed to fetch") {
            throw error;
        }

        throw new Error(
            "Unable to reach the local ModelOps runtime. " +
            "Check Docker Desktop, the runtime status, and browser local-network permissions."
        );

    } finally {

        window.clearTimeout(timeoutId);

    }
}