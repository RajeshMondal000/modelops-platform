import {
    useCallback,
    useEffect,
    useState,
} from "react";

import {
    getDeploymentHealth,
    getDeploymentLogs,
    getDeploymentMetrics,
    predictWithDeployment,
    type Deployment,
    type DeploymentHealth,
    type DeploymentLogs,
    type DeploymentMetrics,
    type DeploymentPrediction,
} from "../services/deployments";

import DeploymentObservabilityCharts, {
    type DeploymentMetricSample,
} from "./DeploymentObservabilityCharts";

export type DeploymentAction =
    | "start"
    | "restart"
    | "stop"
    | "delete";


type DetailTab =
    | "overview"
    | "monitoring"
    | "logs"
    | "predictions";


interface Props {
    deployment: Deployment;

    onBack: () => void;

    onAction: (
        deployment: Deployment,
        action: DeploymentAction,
    ) => Promise<boolean>;

    working: boolean;

    error: string;
    notice: string;
}


function getErrorMessage(error: unknown): string {
    return error instanceof Error
        ? error.message
        : "An unexpected error occurred.";
}


function formatDate(value: string | null): string {
    if (!value) return "—";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "—";
    }

    return date.toLocaleString();
}


function formatBytes(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) {
        return "—";
    }

    if (value < 1024) {
        return `${value} B`;
    }

    const units = ["KB", "MB", "GB", "TB"];

    let size = value;
    let unitIndex = -1;

    do {
        size /= 1024;
        unitIndex += 1;
    } while (
        size >= 1024 &&
        unitIndex < units.length - 1
    );

    return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}


function StatusBadge({
    status,
}: {
    status: string;
}) {
    const styles: Record<string, string> = {
        configured: "border-slate-400/20 bg-slate-400/10 text-slate-300",
        starting: "border-amber-400/20 bg-amber-400/10 text-amber-300",
        running: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
        stopping: "border-amber-400/20 bg-amber-400/10 text-amber-300",
        stopped: "border-slate-400/20 bg-slate-400/10 text-slate-400",
        failed: "border-red-400/20 bg-red-400/10 text-red-300",
    };

    const dots: Record<string, string> = {
        configured: "bg-slate-400",
        starting: "bg-amber-400 animate-pulse",
        running: "bg-emerald-400",
        stopping: "bg-amber-400 animate-pulse",
        stopped: "bg-slate-500",
        failed: "bg-red-400",
    };

    return (
        <span
            className={[
                "inline-flex items-center rounded-full border px-3 py-1",
                "text-xs font-semibold capitalize",
                styles[status] ?? styles.configured,
            ].join(" ")}
        >
            <span
                className={[
                    "mr-2 h-1.5 w-1.5 rounded-full",
                    dots[status] ?? dots.configured,
                ].join(" ")}
            />

            {status}
        </span>
    );
}


function InfoCard({
    label,
    value,
    mono = false,
}: {
    label: string;
    value: string;
    mono?: boolean;
}) {
    return (
        <div className="min-w-0 rounded-xl border border-white/10 bg-[#080b12] p-4">
            <p className="text-xs font-medium text-slate-500">
                {label}
            </p>

            <p
                className={[
                    "mt-2 break-all text-sm text-slate-200",
                    mono ? "font-mono text-xs" : "",
                ].join(" ")}
            >
                {value || "—"}
            </p>
        </div>
    );
}


function MetricCard({
    label,
    value,
    description,
}: {
    label: string;
    value: string;
    description?: string;
}) {
    return (
        <div className="rounded-xl border border-white/10 bg-[#080b12] p-5">
            <p className="text-xs font-medium text-slate-500">
                {label}
            </p>

            <p className="mt-2 text-2xl font-bold tabular-nums text-white">
                {value}
            </p>

            {description && (
                <p className="mt-2 text-xs text-slate-500">
                    {description}
                </p>
            )}
        </div>
    );
}


const RESOURCE_PROFILES = {
    small: "512 MB RAM · 0.5 CPU · 64 PIDs",
    standard: "1 GB RAM · 1 CPU · 128 PIDs",
    large: "2 GB RAM · 2 CPUs · 256 PIDs",
};


export default function DeploymentDetailsWorkspace({
    deployment,
    onBack,
    onAction,
    working,
    error,
    notice,
}: Props) {
    const [activeTab, setActiveTab] =
        useState<DetailTab>("overview");

    const [metrics, setMetrics] =
        useState<DeploymentMetrics | null>(null);

    const [metricsLoading, setMetricsLoading] =
        useState(false);

    const [metricsError, setMetricsError] =
        useState("");

    const [logs, setLogs] =
        useState<DeploymentLogs | null>(null);

    const [logsLoading, setLogsLoading] =
        useState(false);

    const [logsError, setLogsError] =
        useState("");

    const [health, setHealth] =
        useState<DeploymentHealth | null>(null);

    const [healthLoading, setHealthLoading] =
        useState(false);

    const [healthError, setHealthError] =
        useState("");

    const [predictionInput, setPredictionInput] =
        useState(`[
  {}
]`);

    const [predictionResult, setPredictionResult] =
        useState<DeploymentPrediction | null>(null);

    const [predicting, setPredicting] =
        useState(false);

    const [predictionError, setPredictionError] =
        useState("");

    const [predictionNotice, setPredictionNotice] =
        useState("");

    const [copyNotice, setCopyNotice] =
        useState("");

    const deploymentMetricsKey =
        `${deployment.id}:${deployment.started_at ?? ""}`;

    const [metricsHistoryState, setMetricsHistoryState] = useState<{
        key: string;
        samples: DeploymentMetricSample[];
    }>(() => ({
        key: deploymentMetricsKey,
        samples: [],
    }));

    const metricsHistory =
        metricsHistoryState.key === deploymentMetricsKey
            ? metricsHistoryState.samples
            : [];

    const recordMetricsSample = useCallback(
        (result: DeploymentMetrics) => {
            if (!result.available) return;

            const sampledAt =
                result.sampled_at ?? new Date().toISOString();

            const sampledAtMs = Date.parse(sampledAt);

            setMetricsHistoryState((currentState) => {
                const previousSamples =
                    currentState.key === deploymentMetricsKey
                        ? currentState.samples
                        : [];

                const previous =
                    previousSamples[previousSamples.length - 1];

                const previousTime = previous
                    ? Date.parse(previous.sampled_at)
                    : NaN;

                const elapsedSeconds =
                    Number.isFinite(sampledAtMs) &&
                        Number.isFinite(previousTime) &&
                        sampledAtMs > previousTime
                        ? (sampledAtMs - previousTime) / 1000
                        : 5;

                const calculateRate = (
                    current: number | null,
                    previousValue: number | null,
                ): number | null => {
                    if (
                        current == null ||
                        previousValue == null
                    ) {
                        return null;
                    }

                    // Docker network counters are cumulative.
                    // Handle a counter reset after container restart.
                    const delta =
                        current >= previousValue
                            ? current - previousValue
                            : current;

                    return delta / Math.max(elapsedSeconds, 0.001);
                };

                const sample: DeploymentMetricSample = {
                    sampled_at: sampledAt,

                    cpu_percent: result.cpu_percent,
                    memory_percent: result.memory_percent,

                    pids_current: result.pids_current,
                    pids_limit: result.pids_limit,

                    network_rx_bytes: result.network_rx_bytes,
                    network_tx_bytes: result.network_tx_bytes,

                    network_rx_bytes_per_second: calculateRate(
                        result.network_rx_bytes,
                        previous?.network_rx_bytes ?? null,
                    ),

                    network_tx_bytes_per_second: calculateRate(
                        result.network_tx_bytes,
                        previous?.network_tx_bytes ?? null,
                    ),
                };

                return {
                    key: deploymentMetricsKey,
                    samples: [
                        ...previousSamples,
                        sample,
                    ].slice(-60),
                };
            });
        },
        [deploymentMetricsKey],
    );

    const isMetricsLoading =
        metricsLoading ||
        (activeTab === "monitoring" &&
            deployment.status === "running" &&
            metrics === null &&
            !metricsError);

    const isLogsLoading =
        logsLoading ||
        (activeTab === "logs" &&
            logs === null &&
            !logsError);


    function handleSelectTab(tab: DetailTab) {
        setActiveTab(tab);

        if (
            tab === "monitoring" &&
            deployment.status === "running"
        ) {
            setMetricsLoading(true);
            setMetricsError("");
        }

        if (tab === "logs") {
            setLogsLoading(true);
            setLogsError("");
        }
    }


    // -----------------------------------------
    // METRICS
    // -----------------------------------------

    const refreshMetrics = useCallback(async () => {
        setMetricsLoading(true);
        setMetricsError("");

        try {
            const result = await getDeploymentMetrics(
                deployment.id,
            );

            setMetrics(result);
            recordMetricsSample(result);

        } catch (err) {
            setMetricsError(getErrorMessage(err));

        } finally {
            setMetricsLoading(false);
        }
    }, [deployment.id, recordMetricsSample]);


    useEffect(() => {
        if (
            activeTab !== "monitoring" ||
            deployment.status !== "running"
        ) {
            return;
        }

        let cancelled = false;
        let inFlight = false;

        async function pollMetrics() {
            if (inFlight) return;

            inFlight = true;

            try {
                const result = await getDeploymentMetrics(
                    deployment.id,
                );

                if (!cancelled) {
                    setMetrics(result);
                    recordMetricsSample(result);
                    setMetricsError("");
                }

            } catch (err) {
                if (!cancelled) {
                    setMetricsError(getErrorMessage(err));
                }

            } finally {
                inFlight = false;

                if (!cancelled) {
                    setMetricsLoading(false);
                }
            }
        }

        void pollMetrics();

        const intervalId = window.setInterval(() => {
            void pollMetrics();
        }, 5000);

        return () => {
            cancelled = true;
            window.clearInterval(intervalId);
        };
    }, [
        activeTab,
        deployment.id,
        deployment.status,
        recordMetricsSample,
    ]);
    // -----------------------------------------
    // LOGS
    // -----------------------------------------

    const refreshLogs = useCallback(async () => {
        setLogsLoading(true);
        setLogsError("");

        try {
            const result = await getDeploymentLogs(
                deployment.id,
                200,
            );

            setLogs(result);

        } catch (err) {
            setLogsError(getErrorMessage(err));

        } finally {
            setLogsLoading(false);
        }
    }, [deployment.id]);


    useEffect(() => {
        if (activeTab !== "logs") {
            return;
        }

        let cancelled = false;

        async function loadLogs() {
            try {
                const result = await getDeploymentLogs(
                    deployment.id,
                    200,
                );

                if (!cancelled) {
                    setLogs(result);
                    setLogsError("");
                }

            } catch (err) {
                if (!cancelled) {
                    setLogsError(getErrorMessage(err));
                }

            } finally {
                if (!cancelled) {
                    setLogsLoading(false);
                }
            }
        }

        void loadLogs();

        return () => {
            cancelled = true;
        };
    }, [activeTab, deployment.id]);


    // -----------------------------------------
    // HEALTH CHECK
    // -----------------------------------------

    async function handleHealthCheck() {
        setHealthLoading(true);
        setHealthError("");

        try {
            const result = await getDeploymentHealth(
                deployment.id,
            );

            setHealth(result);

        } catch (err) {
            setHealthError(getErrorMessage(err));

        } finally {
            setHealthLoading(false);
        }
    }


    // -----------------------------------------
    // COPY HELPERS
    // -----------------------------------------

    async function handleCopy(
        value: string,
        label: string,
    ) {
        try {
            await navigator.clipboard.writeText(value);
            setCopyNotice(`${label} copied.`);
        } catch {
            setCopyNotice("Clipboard access is unavailable.");
        }
    }


    // -----------------------------------------
    // PREDICTION TESTING
    // -----------------------------------------

    async function handlePredictionTest() {
        setPredictionError("");
        setPredictionNotice("");
        setPredictionResult(null);

        let records: Record<string, unknown>[];

        try {
            const parsed: unknown = JSON.parse(predictionInput);

            if (
                !Array.isArray(parsed) ||
                parsed.length === 0 ||
                !parsed.every(
                    (item) =>
                        typeof item === "object" &&
                        item !== null &&
                        !Array.isArray(item),
                )
            ) {
                throw new Error(
                    "Input must be a non-empty JSON array of records.",
                );
            }

            records = parsed as Record<string, unknown>[];

        } catch (err) {
            setPredictionError(getErrorMessage(err));
            return;
        }

        setPredicting(true);

        try {
            const result = await predictWithDeployment(
                deployment.id,
                records,
            );

            setPredictionResult(result);
            setPredictionNotice("Prediction completed successfully.");

        } catch (err) {
            setPredictionError(getErrorMessage(err));

        } finally {
            setPredicting(false);
        }
    }


    const tabs: {
        id: DetailTab;
        label: string;
        description: string;
    }[] = [
            {
                id: "overview",
                label: "Overview",
                description: "Deployment configuration and runtime details",
            },
            {
                id: "monitoring",
                label: "Monitoring",
                description: "Live resource utilization and container health",
            },
            {
                id: "logs",
                label: "Logs",
                description: "Container stdout and stderr output",
            },
            {
                id: "predictions",
                label: "Prediction testing",
                description: "Send sample records to this deployment",
            },
        ];


    return (
        <section className="space-y-6">

            {/* BREADCRUMB / BACK */}

            <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-2 text-sm font-medium text-slate-400 transition hover:text-white"
            >
                <span aria-hidden="true">←</span>
                Back to deployments
            </button>


            {/* DETAIL HEADER */}

            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:p-7">

                <div className="flex flex-wrap items-start justify-between gap-5">

                    <div className="min-w-0">

                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-400">
                            Deployment details
                        </p>

                        <div className="mt-3 flex flex-wrap items-center gap-3">

                            <h2 className="break-all text-2xl font-bold tracking-tight text-white sm:text-3xl">
                                {deployment.name}
                            </h2>

                            <StatusBadge status={deployment.status} />

                        </div>

                        <p className="mt-3 text-sm text-slate-400">
                            {deployment.model_name}
                            {" · "}
                            Version {deployment.model_version}
                            {" · "}
                            {deployment.environment}
                        </p>

                        <p className="mt-2 break-all font-mono text-[10px] text-slate-600">
                            {deployment.id}
                        </p>

                    </div>


                    {/* LIFECYCLE ACTIONS */}

                    <div className="flex flex-wrap gap-2">

                        {(deployment.status === "configured" ||
                            deployment.status === "stopped" ||
                            deployment.status === "failed") && (

                                <button
                                    type="button"
                                    onClick={() => void onAction(deployment, "start")}
                                    disabled={working}
                                    className="rounded-lg bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-40"
                                >
                                    {working ? "Working..." : "Start"}
                                </button>

                            )}


                        {deployment.status === "running" && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => void onAction(deployment, "restart")}
                                    disabled={working}
                                    className="rounded-lg border border-indigo-400/20 px-4 py-2.5 text-xs font-semibold text-indigo-300 transition hover:bg-indigo-400/10 disabled:opacity-40"
                                >
                                    {working ? "Working..." : "Restart"}
                                </button>

                                <button
                                    type="button"
                                    onClick={() => void onAction(deployment, "stop")}
                                    disabled={working}
                                    className="rounded-lg border border-amber-400/20 px-4 py-2.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-400/10 disabled:opacity-40"
                                >
                                    Stop
                                </button>
                            </>
                        )}


                        {deployment.status === "configured" && (
                            <button
                                type="button"
                                onClick={() => void onAction(deployment, "stop")}
                                disabled={working}
                                className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-400 transition hover:bg-white/5 disabled:opacity-40"
                            >
                                Mark stopped
                            </button>
                        )}


                        {deployment.status === "failed" && (
                            <button
                                type="button"
                                onClick={() => void onAction(deployment, "stop")}
                                disabled={working}
                                className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-400 transition hover:bg-white/5 disabled:opacity-40"
                            >
                                Clear failed state
                            </button>
                        )}


                        {deployment.status === "stopped" && (
                            <button
                                type="button"
                                onClick={() => void onAction(deployment, "delete")}
                                disabled={working}
                                className="rounded-lg border border-red-400/20 px-4 py-2.5 text-xs font-semibold text-red-300 transition hover:bg-red-400/10 disabled:opacity-40"
                            >
                                Delete
                            </button>
                        )}

                    </div>

                </div>


                {deployment.status === "starting" ||
                    deployment.status === "stopping" ? (
                    <p className="mt-5 rounded-lg border border-amber-400/20 bg-amber-400/[0.04] p-3 text-xs text-amber-300">
                        A runtime transition is in progress. Some actions are temporarily unavailable.
                    </p>
                ) : null}

            </div>


            {/* SHARED FEEDBACK */}

            {error && (
                <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-4">
                    <p className="text-sm font-semibold text-red-400">
                        Deployment operation failed
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-400">
                        {error}
                    </p>
                </div>
            )}

            {notice && (
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
                    <p className="text-sm text-emerald-400">
                        {notice}
                    </p>
                </div>
            )}

            {copyNotice && (
                <p className="text-xs text-slate-400">
                    {copyNotice}
                </p>
            )}


            {/* DETAIL TABS */}

            <div className="overflow-x-auto border-b border-white/10">

                <div className="flex min-w-max gap-2">

                    {tabs.map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => handleSelectTab(tab.id)}
                            aria-pressed={activeTab === tab.id}
                            className={[
                                "border-b-2 px-4 py-3 text-sm font-semibold transition",
                                activeTab === tab.id
                                    ? "border-indigo-400 text-white"
                                    : "border-transparent text-slate-500 hover:text-slate-200",
                            ].join(" ")}
                        >
                            {tab.label}
                        </button>
                    ))}

                </div>

            </div>


            {/* TAB DESCRIPTION */}

            <p className="text-xs text-slate-500">
                {tabs.find((tab) => tab.id === activeTab)?.description}
            </p>


            {/* ------------------------------------- */}
            {/* OVERVIEW */}
            {/* ------------------------------------- */}

            {activeTab === "overview" && (

                <div className="space-y-5">

                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">

                        <InfoCard
                            label="Registered model"
                            value={deployment.model_name}
                        />

                        <InfoCard
                            label="Model version"
                            value={`Version ${deployment.model_version}`}
                        />

                        <InfoCard
                            label="Environment"
                            value={deployment.environment}
                        />

                        <InfoCard
                            label="Resource profile"
                            value={deployment.resource_profile}
                        />

                        <InfoCard
                            label="Resource limits"
                            value={RESOURCE_PROFILES[deployment.resource_profile]}
                        />

                        <InfoCard
                            label="MLflow run ID"
                            value={deployment.mlflow_run_id ?? "Not available"}
                            mono
                        />

                        <InfoCard
                            label="Created"
                            value={formatDate(deployment.created_at)}
                        />

                        <InfoCard
                            label="Last updated"
                            value={formatDate(deployment.updated_at)}
                        />

                        <InfoCard
                            label="Last started"
                            value={formatDate(deployment.started_at)}
                        />

                        <InfoCard
                            label="Last stopped"
                            value={formatDate(deployment.stopped_at)}
                        />

                        <InfoCard
                            label="Model URI"
                            value={deployment.model_uri}
                            mono
                        />

                        <InfoCard
                            label="Deployment ID"
                            value={deployment.id}
                            mono
                        />

                    </div>


                    {deployment.description && (
                        <div className="rounded-xl border border-white/10 bg-[#080b12] p-5">
                            <p className="text-xs font-medium text-slate-500">
                                Description
                            </p>

                            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-300">
                                {deployment.description}
                            </p>
                        </div>
                    )}


                    {deployment.status === "running" &&
                        deployment.endpoint_path && (

                            <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.04] p-5">

                                <div className="flex flex-wrap items-center justify-between gap-3">

                                    <div className="min-w-0">
                                        <p className="text-xs font-semibold text-emerald-300">
                                            Prediction endpoint
                                        </p>

                                        <p className="mt-2 break-all font-mono text-xs text-slate-300">
                                            {deployment.endpoint_path}
                                        </p>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() =>
                                            void handleCopy(
                                                deployment.endpoint_path!,
                                                "Endpoint path",
                                            )
                                        }
                                        className="shrink-0 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/5"
                                    >
                                        Copy endpoint
                                    </button>

                                </div>

                            </div>

                        )}


                    {deployment.last_error && (
                        <div className="rounded-xl border border-red-400/20 bg-red-400/[0.04] p-5">
                            <p className="text-xs font-semibold text-red-300">
                                Last runtime error
                            </p>

                            <p className="mt-2 break-words whitespace-pre-wrap text-sm leading-6 text-slate-400">
                                {deployment.last_error}
                            </p>
                        </div>
                    )}


                    <div className="rounded-xl border border-white/10 bg-[#080b12] p-5">

                        <div className="flex flex-wrap items-center justify-between gap-3">

                            <div>
                                <h3 className="font-semibold text-white">
                                    Runtime health
                                </h3>

                                <p className="mt-1 text-xs text-slate-500">
                                    Check whether the serving process is ready to accept predictions.
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={() => void handleHealthCheck()}
                                disabled={
                                    healthLoading ||
                                    deployment.status !== "running"
                                }
                                className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
                            >
                                {healthLoading ? "Checking..." : "Check health"}
                            </button>

                        </div>


                        {healthError && (
                            <p className="mt-3 text-xs text-red-300">
                                {healthError}
                            </p>
                        )}


                        {health && (
                            <div className="mt-4 flex flex-wrap items-center gap-3">

                                <span
                                    className={[
                                        "rounded-full border px-3 py-1 text-xs font-semibold",
                                        health.ready
                                            ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-300"
                                            : "border-amber-400/20 bg-amber-400/10 text-amber-300",
                                    ].join(" ")}
                                >
                                    {health.ready ? "Ready" : "Not ready"}
                                </span>

                                <span className="text-xs text-slate-400">
                                    {health.ready
                                        ? "Serving endpoint is ready."
                                        : "Serving endpoint is not ready."}
                                </span>

                            </div>
                        )}


                        {deployment.status !== "running" && (
                            <p className="mt-3 text-xs text-slate-500">
                                Start this deployment to run a health check.
                            </p>
                        )}

                    </div>

                </div>

            )}


            {/* ------------------------------------- */}
            {/* MONITORING */}
            {/* ------------------------------------- */}

            {activeTab === "monitoring" && (

                <div className="space-y-5">

                    <div className="flex flex-wrap items-center justify-between gap-3">

                        <div>
                            <h3 className="font-semibold text-white">
                                Container resource usage
                            </h3>

                            <p className="mt-1 text-xs text-slate-500">
                                Metrics automatically refresh every five seconds while this tab is active.
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => void refreshMetrics()}
                            disabled={
                                isMetricsLoading ||
                                deployment.status !== "running"
                            }
                            className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
                        >
                            {isMetricsLoading ? "Refreshing..." : "Refresh now"}
                        </button>

                    </div>


                    {metricsError && (
                        <div className="rounded-lg border border-red-400/20 bg-red-400/[0.04] p-4 text-xs text-red-300">
                            {metricsError}
                        </div>
                    )}


                    {deployment.status !== "running" && (
                        <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-8 text-center">
                            <p className="font-medium text-slate-300">
                                Runtime metrics are not available
                            </p>

                            <p className="mt-2 text-sm text-slate-500">
                                Start this deployment to view live CPU, memory, process, and network metrics.
                            </p>
                        </div>
                    )}


                    {deployment.status === "running" && (
                        <>
                            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">

                                <MetricCard
                                    label="CPU utilization"
                                    value={
                                        metrics?.cpu_percent != null
                                            ? `${metrics.cpu_percent.toFixed(2)}%`
                                            : "—"
                                    }
                                    description="Container CPU usage"
                                />

                                <MetricCard
                                    label="Memory usage"
                                    value={
                                        metrics
                                            ? `${formatBytes(metrics.memory_usage_bytes)} / ${formatBytes(metrics.memory_limit_bytes)}`
                                            : "—"
                                    }
                                    description={
                                        metrics?.memory_percent != null
                                            ? `${metrics.memory_percent.toFixed(2)}% of limit`
                                            : "Working set / limit"
                                    }
                                />

                                <MetricCard
                                    label="Processes"
                                    value={
                                        metrics?.pids_current != null
                                            ? `${metrics.pids_current} / ${metrics.pids_limit ?? "—"}`
                                            : "—"
                                    }
                                    description="Current PIDs / configured limit"
                                />

                                <MetricCard
                                    label="Network RX / TX"
                                    value={
                                        metrics
                                            ? `${formatBytes(metrics.network_rx_bytes)} / ${formatBytes(metrics.network_tx_bytes)}`
                                            : "—"
                                    }
                                    description="Cumulative received / transmitted"
                                />

                            </div>


                            <DeploymentObservabilityCharts
                                history={metricsHistory}
                            />


                            {metrics?.available &&
                                metrics.memory_percent != null && (

                                    <div className="rounded-xl border border-white/10 bg-[#080b12] p-5">

                                        <div className="flex items-center justify-between gap-3">
                                            <p className="text-xs font-medium text-slate-400">
                                                Memory utilization
                                            </p>

                                            <p className="text-xs font-semibold tabular-nums text-indigo-300">
                                                {metrics.memory_percent.toFixed(2)}%
                                            </p>
                                        </div>

                                        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
                                            <div
                                                className="h-full rounded-full bg-indigo-400 transition-all duration-500"
                                                style={{
                                                    width: `${Math.min(
                                                        Math.max(metrics.memory_percent, 0),
                                                        100,
                                                    )}%`,
                                                }}
                                            />
                                        </div>

                                    </div>

                                )}


                            <div className="rounded-xl border border-white/10 bg-[#080b12] p-5">

                                <h4 className="font-semibold text-white">
                                    Runtime state
                                </h4>

                                <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">

                                    <InfoCard
                                        label="Container state"
                                        value={metrics?.runtime_state ?? "Awaiting metrics"}
                                    />

                                    <InfoCard
                                        label="Container health"
                                        value={metrics?.health ?? "Unknown"}
                                    />

                                    <InfoCard
                                        label="Readiness"
                                        value={
                                            metrics
                                                ? metrics.ready ? "Ready" : "Not ready"
                                                : "Awaiting metrics"
                                        }
                                    />

                                    <InfoCard
                                        label="Last sample"
                                        value={formatDate(metrics?.sampled_at ?? null)}
                                    />

                                </div>

                            </div>


                            {metrics?.container_name && (
                                <div className="rounded-xl border border-white/10 bg-[#080b12] p-5">
                                    <div>
                                        <h4 className="font-semibold text-white">
                                            Runtime container identity
                                        </h4>

                                        <p className="mt-1 text-xs text-slate-500">
                                            Docker container metadata and configured resource allocation.
                                        </p>
                                    </div>

                                    <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                                        <InfoCard
                                            label="Container name"
                                            value={metrics.container_name}
                                            mono
                                        />

                                        <InfoCard
                                            label="Container ID"
                                            value={
                                                metrics.container_id
                                                    ? `${metrics.container_id.slice(0, 12)}…`
                                                    : "—"
                                            }
                                            mono
                                        />

                                        <InfoCard
                                            label="Serving image"
                                            value={metrics.image ?? "—"}
                                            mono
                                        />

                                        <InfoCard
                                            label="CPU allocation"
                                            value={
                                                metrics.cpu_limit_nanos != null
                                                    ? `${(
                                                        metrics.cpu_limit_nanos / 1_000_000_000
                                                    ).toFixed(2)} vCPU`
                                                    : "—"
                                            }
                                        />

                                        <InfoCard
                                            label="Container created"
                                            value={formatDate(
                                                metrics.container_created_at,
                                            )}
                                        />

                                        <InfoCard
                                            label="Container started"
                                            value={formatDate(
                                                metrics.container_started_at,
                                            )}
                                        />

                                        <InfoCard
                                            label="Exit code"
                                            value={
                                                metrics.container_exit_code != null
                                                    ? String(metrics.container_exit_code)
                                                    : "—"
                                            }
                                        />
                                    </div>
                                </div>
                            )}
                        </>
                    )}

                </div>

            )}


            {/* ------------------------------------- */}
            {/* LOGS */}
            {/* ------------------------------------- */}

            {activeTab === "logs" && (

                <div className="space-y-4">

                    <div className="flex flex-wrap items-center justify-between gap-3">

                        <div>
                            <h3 className="font-semibold text-white">
                                Container logs
                            </h3>

                            <p className="mt-1 text-xs text-slate-500">
                                Latest 200 stdout and stderr lines, including timestamps.
                            </p>
                        </div>

                        <div className="flex flex-wrap gap-2">

                            <button
                                type="button"
                                onClick={() => void refreshLogs()}
                                disabled={isLogsLoading}
                                className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
                            >
                                {isLogsLoading ? "Refreshing..." : "Refresh logs"}
                            </button>

                            <button
                                type="button"
                                onClick={() =>
                                    void handleCopy(logs?.logs ?? "", "Logs")
                                }
                                disabled={!logs?.logs}
                                className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
                            >
                                Copy logs
                            </button>

                        </div>

                    </div>


                    {logsError && (
                        <div className="rounded-lg border border-red-400/20 bg-red-400/[0.04] p-4 text-xs text-red-300">
                            {logsError}
                        </div>
                    )}


                    <div className="overflow-hidden rounded-xl border border-white/10 bg-[#080b12]">

                        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                            <div className="flex items-center gap-2">
                                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                                <span className="text-xs font-medium text-slate-400">
                                    Runtime output
                                </span>
                            </div>

                            <span className="text-[10px] text-slate-600">
                                {logs?.retrieved_at
                                    ? `Updated ${formatDate(logs.retrieved_at)}`
                                    : "No retrieval yet"}
                            </span>
                        </div>


                        <div className="max-h-[560px] min-h-64 overflow-auto p-4">

                            {isLogsLoading && !logs && (
                                <p className="text-xs text-slate-500">
                                    Loading container logs...
                                </p>
                            )}

                            {logs?.available ? (
                                <pre className="whitespace-pre-wrap break-all font-mono text-[11px] leading-5 text-slate-300">
                                    {logs.logs ||
                                        "The container has not produced any log output yet."}
                                </pre>
                            ) : !isLogsLoading ? (
                                <p className="text-xs text-slate-500">
                                    No serving container logs are available.
                                    A container is created when the deployment is started.
                                </p>
                            ) : null}

                        </div>

                    </div>


                    {logs?.truncated && (
                        <p className="text-xs text-amber-300">
                            The log response was truncated to the latest 64 KB.
                        </p>
                    )}

                </div>

            )}


            {/* ------------------------------------- */}
            {/* PREDICTION TESTING */}
            {/* ------------------------------------- */}

            {activeTab === "predictions" && (

                <div className="space-y-5">

                    <div>
                        <h3 className="font-semibold text-white">
                            Test prediction endpoint
                        </h3>

                        <p className="mt-1 text-xs leading-5 text-slate-500">
                            Submit a JSON array of records using the original feature names expected by this model version.
                        </p>
                    </div>


                    {deployment.status !== "running" && (
                        <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-8 text-center">
                            <p className="font-medium text-slate-300">
                                Deployment is not running
                            </p>

                            <p className="mt-2 text-sm text-slate-500">
                                Start this deployment before sending prediction requests.
                            </p>
                        </div>
                    )}


                    {deployment.status === "running" && (

                        <div className="grid gap-5 xl:grid-cols-2">

                            <div className="min-w-0">

                                <label
                                    htmlFor="deployment-prediction-input"
                                    className="mb-2 block text-xs font-medium text-slate-400"
                                >
                                    Input records (JSON)
                                </label>

                                <textarea
                                    id="deployment-prediction-input"
                                    value={predictionInput}
                                    onChange={(event) =>
                                        setPredictionInput(event.target.value)
                                    }
                                    rows={16}
                                    spellCheck={false}
                                    className="w-full rounded-xl border border-white/10 bg-[#080b12] p-4 font-mono text-xs leading-6 text-slate-200 outline-none transition focus:border-indigo-400"
                                />

                                {predictionError && (
                                    <p className="mt-3 whitespace-pre-wrap text-xs text-red-300">
                                        {predictionError}
                                    </p>
                                )}

                                <button
                                    type="button"
                                    onClick={() => void handlePredictionTest()}
                                    disabled={predicting}
                                    className="mt-4 w-full rounded-lg bg-indigo-500 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    {predicting
                                        ? "Generating predictions..."
                                        : "Run prediction"}
                                </button>

                            </div>


                            <div className="min-w-0">

                                <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                                    <label className="text-xs font-medium text-slate-400">
                                        Prediction response
                                    </label>

                                    {predictionResult && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                void handleCopy(
                                                    JSON.stringify(
                                                        predictionResult,
                                                        null,
                                                        2,
                                                    ),
                                                    "Prediction response",
                                                )
                                            }
                                            className="text-xs font-medium text-indigo-300 hover:text-indigo-200"
                                        >
                                            Copy JSON
                                        </button>
                                    )}
                                </div>


                                {predictionNotice && (
                                    <p className="mb-3 text-xs text-emerald-300">
                                        {predictionNotice}
                                    </p>
                                )}


                                {predictionResult ? (
                                    <div className="space-y-3">

                                        <div className="grid grid-cols-2 gap-3">
                                            <MetricCard
                                                label="Rows predicted"
                                                value={String(predictionResult.rows_predicted)}
                                            />

                                            <MetricCard
                                                label="Model version"
                                                value={predictionResult.version}
                                            />
                                        </div>

                                        <pre className="max-h-[520px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-white/10 bg-[#080b12] p-4 font-mono text-xs leading-5 text-slate-300">
                                            {JSON.stringify(
                                                predictionResult,
                                                null,
                                                2,
                                            )}
                                        </pre>

                                    </div>
                                ) : (
                                    <div className="flex min-h-72 items-center justify-center rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-6 text-center">
                                        <p className="text-sm text-slate-500">
                                            Prediction results will appear here.
                                        </p>
                                    </div>
                                )}

                            </div>

                        </div>

                    )}

                </div>

            )}

        </section>
    );
}