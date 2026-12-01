import {
    useCallback,
    useEffect,
    useMemo,
    useState,
    type FormEvent,
} from "react";

import {
    listRegisteredModels,
    type RegisteredModel,
} from "../services/registry";

import {
    createDeployment,
    listDeployments,
    startDeployment,
    restartDeployment,
    stopDeployment,
    deleteDeployment,
    getDeploymentHealth,
    predictWithDeployment,
    getDeploymentMetrics,
    getDeploymentLogs,
    type Deployment,
    type DeploymentEnvironment,
    type DeploymentHealth,
    type DeploymentPrediction,
    type DeploymentResourceProfile,
    type DeploymentMetrics,
    type DeploymentLogs,
} from "../services/deployments";


interface ModelVersionOption {
    key: string;
    modelName: string;
    version: number;
    displayName: string;
}


function getErrorMessage(error: unknown): string {
    return error instanceof Error
        ? error.message
        : "An unexpected error occurred.";
}


function formatDate(value: string | null): string {

    if (!value) return "—";

    return new Date(value).toLocaleString();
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
    } while (size >= 1024 && unitIndex < units.length - 1);

    return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}

function formatEnvironment(value: string): string {

    return value.charAt(0).toUpperCase() + value.slice(1);
}


function StatusBadge({
    status,
}: {
    status: string;
}) {

    const styles: Record<string, string> = {
        configured:
            "border-slate-400/20 bg-slate-400/10 text-slate-300",

        starting:
            "border-amber-400/20 bg-amber-400/10 text-amber-300",

        running:
            "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",

        stopping:
            "border-amber-400/20 bg-amber-400/10 text-amber-300",

        stopped:
            "border-slate-400/20 bg-slate-400/10 text-slate-400",

        failed:
            "border-red-400/20 bg-red-400/10 text-red-300",
    };

    return (
        <span
            className={[
                "inline-flex rounded-full border px-3 py-1",
                "text-xs font-semibold capitalize",
                styles[status] ?? styles.configured,
            ].join(" ")}
        >
            {status}
        </span>
    );
}


function MetricCard({
    label,
    value,
}: {
    label: string;
    value: string | number;
}) {

    return (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
            <p className="text-xs font-medium text-slate-500">
                {label}
            </p>

            <p className="mt-2 text-2xl font-bold tabular-nums text-white">
                {value}
            </p>
        </div>
    );
}


export default function DeploymentsWorkspace() {

    // ---------------------------------------------
    // STATE
    // ---------------------------------------------

    const [deployments, setDeployments] = useState<Deployment[]>([]);
    const [registeredModels, setRegisteredModels] = useState<RegisteredModel[]>([]);

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [creating, setCreating] = useState(false);

    const [workingDeploymentId, setWorkingDeploymentId] = useState("");

    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const [deploymentName, setDeploymentName] = useState("");
    const [selectedModelVersion, setSelectedModelVersion] = useState("");
    const [environment, setEnvironment] =
        useState<DeploymentEnvironment>("development");
    const [description, setDescription] = useState("");

    const [resourceProfile, setResourceProfile] =
        useState<DeploymentResourceProfile>("standard");

    const [health, setHealth] = useState<
        Record<string, DeploymentHealth>
    >({});

    const [observabilityOpen, setObservabilityOpen] = useState<
        Record<string, boolean>
    >({});

    const [deploymentMetrics, setDeploymentMetrics] = useState<
        Record<string, DeploymentMetrics>
    >({});

    const [deploymentLogs, setDeploymentLogs] = useState<
        Record<string, DeploymentLogs>
    >({});

    const [logsLoadingId, setLogsLoadingId] = useState("");


    const [testDeploymentId, setTestDeploymentId] = useState("");
    const [predictionInput, setPredictionInput] = useState(
        `[
  {}
]`,
    );
    const [predictionResult, setPredictionResult] =
        useState<DeploymentPrediction | null>(null);
    const [predicting, setPredicting] = useState(false);


    // ---------------------------------------------
    // LOAD REGISTERED MODEL VERSIONS
    // ---------------------------------------------

    const modelVersionOptions = useMemo<ModelVersionOption[]>(() => {

        return registeredModels.flatMap((model) => {

            return model.versions
                .filter((version) => (
                    version.status === "READY" &&
                    version.tags["modelops.lifecycle_status"] !== "archived"
                ))
                .map((version) => ({
                    key: `${model.name}@${version.version}`,
                    modelName: model.name,
                    version: Number(version.version),
                    displayName: `${model.name} · Version ${version.version}`,
                }));

        });

    }, [registeredModels]);

    const activeModelVersion =
        modelVersionOptions.find(
            (option) => option.key === selectedModelVersion,
        )?.key ?? modelVersionOptions[0]?.key ?? "";


    // ---------------------------------------------
    // REFRESH DATA
    // ---------------------------------------------

    const loadWorkspace = useCallback(async () => {
        const [deploymentResult, modelResult] = await Promise.allSettled([
            listDeployments(),
            listRegisteredModels(),
        ]);

        const failures: string[] = [];

        // Load deployments independently.
        if (deploymentResult.status === "fulfilled") {
            setDeployments(deploymentResult.value.items);
        } else {
            failures.push(
                `GET /api/v1/deployments: ${getErrorMessage(
                    deploymentResult.reason,
                )}`,
            );
        }

        // Load registered models independently.
        if (modelResult.status === "fulfilled") {
            setRegisteredModels(modelResult.value.items);
        } else {
            failures.push(
                `GET /api/v1/registry/models: ${getErrorMessage(
                    modelResult.reason,
                )}`,
            );
        }

        if (failures.length > 0) {
            throw new Error(failures.join("\n"));
        }
    }, []);


    useEffect(() => {
        let cancelled = false;

        async function initialize() {
            setLoading(true);
            setError("");

            try {
                await loadWorkspace();
            } catch (err) {
                if (!cancelled) {
                    setError(getErrorMessage(err));
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        }

        void initialize();

        return () => {
            cancelled = true;
        };
    }, [loadWorkspace]);

    const observedRunningDeploymentIds = useMemo(
        () =>
            deployments
                .filter((deployment) => (
                    deployment.status === "running" &&
                    observabilityOpen[deployment.id]
                ))
                .map((deployment) => deployment.id),
        [deployments, observabilityOpen],
    );


    useEffect(() => {
        if (observedRunningDeploymentIds.length === 0) {
            return;
        }

        let cancelled = false;
        let inFlight = false;

        async function refreshMetrics() {
            if (inFlight) return;

            inFlight = true;

            try {
                const results = await Promise.allSettled(
                    observedRunningDeploymentIds.map(
                        (id) => getDeploymentMetrics(id),
                    ),
                );

                if (cancelled) return;

                setDeploymentMetrics((current) => {
                    const updated = { ...current };

                    results.forEach((result, index) => {
                        if (result.status === "fulfilled") {
                            const deploymentId =
                                observedRunningDeploymentIds[index];

                            updated[deploymentId] = result.value;
                        }
                    });

                    return updated;
                });

            } finally {
                inFlight = false;
            }
        }

        void refreshMetrics();

        const intervalId = window.setInterval(() => {
            void refreshMetrics();
        }, 5000);

        return () => {
            cancelled = true;
            window.clearInterval(intervalId);
        };
    }, [observedRunningDeploymentIds]);


    async function handleRefresh() {

        setRefreshing(true);
        setError("");

        try {

            await loadWorkspace();

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setRefreshing(false);

        }
    }


    // ---------------------------------------------
    // CREATE DEPLOYMENT
    // ---------------------------------------------

    async function handleCreateDeployment(
        event: FormEvent<HTMLFormElement>,
    ) {

        event.preventDefault();

        setError("");
        setNotice("");

        const selected = modelVersionOptions.find(
            (option) => option.key === activeModelVersion,
        );

        if (!selected) {
            setError("Select a READY model version first.");
            return;
        }

        if (!deploymentName.trim()) {
            setError("Enter a deployment name.");
            return;
        }

        setCreating(true);

        try {

            const result = await createDeployment({
                name: deploymentName.trim(),
                model_name: selected.modelName,
                model_version: selected.version,
                environment,
                description: description.trim() || undefined,
                resource_profile: resourceProfile,
            });

            setDeploymentName("");
            setDescription("");
            setResourceProfile("standard");

            setNotice(
                `Deployment "${result.name}" was created successfully.`,
            );

            await loadWorkspace();

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setCreating(false);

        }
    }

    // ---------------------------------------------
    // DEPLOYMENT ACTIONS
    // ---------------------------------------------

    async function handleAction(
        deployment: Deployment,
        action: "start" | "restart" | "stop" | "delete",
    ) {

        setError("");
        setNotice("");

        if (action === "stop") {

            const confirmed = window.confirm(
                `Stop deployment "${deployment.name}"?`,
            );

            if (!confirmed) return;
        }

        if (action === "delete") {

            const confirmed = window.confirm(
                `Permanently delete deployment "${deployment.name}"?`,
            );

            if (!confirmed) return;
        }

        setWorkingDeploymentId(deployment.id);

        try {

            if (action === "start") {
                await startDeployment(deployment.id);
            }

            if (action === "restart") {
                await restartDeployment(deployment.id);
            }

            if (action === "stop") {
                await stopDeployment(deployment.id);
            }

            if (action === "delete") {
                await deleteDeployment(deployment.id);

                setHealth((current) => {
                    const updated = { ...current };
                    delete updated[deployment.id];
                    return updated;
                });

                if (testDeploymentId === deployment.id) {
                    setTestDeploymentId("");
                    setPredictionResult(null);
                }
            }

            const messages = {
                start: "Deployment started successfully.",
                restart: "Deployment restarted successfully.",
                stop: "Deployment stopped successfully.",
                delete: "Deployment deleted successfully.",
            };

            setNotice(messages[action]);

            await loadWorkspace();

        } catch (err) {

            setError(getErrorMessage(err));

            // Refresh even after an action error because the backend may
            // have changed the deployment state before reporting the error.
            try {
                await loadWorkspace();
            } catch {
                // Preserve the original operation error.
            }

        } finally {

            setWorkingDeploymentId("");

        }
    }


    // ---------------------------------------------
    // HEALTH CHECK
    // ---------------------------------------------

    async function handleHealthCheck(deployment: Deployment) {

        setError("");

        try {

            const result = await getDeploymentHealth(deployment.id);

            setHealth((current) => ({
                ...current,
                [deployment.id]: result,
            }));

            setNotice(
                result.ready
                    ? `Deployment "${deployment.name}" is healthy.`
                    : `Deployment "${deployment.name}" is not ready.`,
            );

        } catch (err) {

            setError(getErrorMessage(err));

        }
    }

    async function handleRefreshMetrics(
        deploymentId: string,
    ) {
        try {
            const result = await getDeploymentMetrics(deploymentId);

            setDeploymentMetrics((current) => ({
                ...current,
                [deploymentId]: result,
            }));

        } catch (err) {
            setError(getErrorMessage(err));
        }
    }


    async function handleRefreshLogs(
        deploymentId: string,
    ) {
        setLogsLoadingId(deploymentId);

        try {
            const result = await getDeploymentLogs(
                deploymentId,
                200,
            );

            setDeploymentLogs((current) => ({
                ...current,
                [deploymentId]: result,
            }));

        } catch (err) {
            setError(getErrorMessage(err));

        } finally {
            setLogsLoadingId("");
        }
    }


    function handleToggleObservability(
        deployment: Deployment,
    ) {
        const opening = !observabilityOpen[deployment.id];

        setObservabilityOpen((current) => ({
            ...current,
            [deployment.id]: opening,
        }));

        if (opening) {
            void handleRefreshLogs(deployment.id);
        }
    }


    // ---------------------------------------------
    // COPY ENDPOINT
    // ---------------------------------------------

    async function handleCopyEndpoint(deployment: Deployment) {

        if (!deployment.endpoint_path) return;

        try {

            await navigator.clipboard.writeText(
                deployment.endpoint_path,
            );

            setNotice("Prediction endpoint path copied.");

        } catch {

            setError(
                "Could not copy the endpoint. Copy the displayed path manually.",
            );

        }
    }


    // ---------------------------------------------
    // TEST DEPLOYMENT ENDPOINT
    // ---------------------------------------------

    function openPredictionTester(deployment: Deployment) {

        setTestDeploymentId(deployment.id);
        setPredictionResult(null);

        setPredictionInput(`[
  {}
]`);
    }


    async function handlePredictionTest() {

        if (!testDeploymentId) return;

        setError("");
        setNotice("");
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

            setError(getErrorMessage(err));
            return;

        }

        setPredicting(true);

        try {

            const result = await predictWithDeployment(
                testDeploymentId,
                records,
            );

            setPredictionResult(result);
            setNotice("Prediction completed successfully.");

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setPredicting(false);

        }
    }

    // ---------------------------------------------
    // DERIVED METRICS
    // ---------------------------------------------

    const runningCount = deployments.filter(
        (deployment) => deployment.status === "running",
    ).length;

    const failedCount = deployments.filter(
        (deployment) => deployment.status === "failed",
    ).length;

    const activeCount = deployments.filter(
        (deployment) => (
            deployment.status === "running" ||
            deployment.status === "starting" ||
            deployment.status === "stopping"
        ),
    ).length;


    // ---------------------------------------------
    // RENDER
    // ---------------------------------------------

    return (

        <section className="space-y-8">

            {/* HEADER */}

            <div className="flex flex-wrap items-start justify-between gap-4">

                <div>

                    <p className="text-sm font-medium uppercase tracking-[0.2em] text-indigo-400">
                        Model Serving
                    </p>

                    <h2 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
                        Deployment Management
                    </h2>

                    <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">
                        Create model deployments, manage their runtime lifecycle,
                        inspect endpoint health, and test predictions.
                    </p>

                </div>


                <button
                    type="button"
                    onClick={handleRefresh}
                    disabled={refreshing || loading}
                    className="rounded-lg border border-white/10 px-4 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
                >
                    {refreshing ? "Refreshing..." : "Refresh"}
                </button>

            </div>


            {/* ERROR */}

            {error && (

                <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-4">

                    <p className="text-sm font-semibold text-red-400">
                        Deployment operation failed
                    </p>

                    <p className="mt-1 text-sm text-slate-400">
                        {error}
                    </p>

                </div>

            )}


            {/* NOTICE */}

            {notice && (

                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">

                    <p className="text-sm text-emerald-400">
                        {notice}
                    </p>

                </div>

            )}


            {/* SUMMARY */}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">

                <MetricCard
                    label="Total deployments"
                    value={deployments.length}
                />

                <MetricCard
                    label="Running"
                    value={runningCount}
                />

                <MetricCard
                    label="Starting / stopping"
                    value={deployments.filter(
                        (item) => (
                            item.status === "starting" ||
                            item.status === "stopping"
                        ),
                    ).length}
                />

                <MetricCard
                    label="Failed"
                    value={failedCount}
                />

            </div>


            {/* CREATE DEPLOYMENT */}

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6">

                <div className="mb-6">

                    <h3 className="text-lg font-semibold">
                        Create deployment
                    </h3>

                    <p className="mt-1 text-sm text-slate-500">
                        Select a ready, non-archived model version and create
                        a deployment configuration.
                    </p>

                </div>


                <form
                    onSubmit={handleCreateDeployment}
                    className="grid gap-5 lg:grid-cols-2"
                >

                    <div>

                        <label
                            htmlFor="deployment-name"
                            className="text-sm font-medium text-slate-300"
                        >
                            Deployment name
                        </label>

                        <input
                            id="deployment-name"
                            value={deploymentName}
                            onChange={(event) =>
                                setDeploymentName(event.target.value)
                            }
                            placeholder="titanic-production"
                            maxLength={128}
                            required
                            className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 text-sm text-white outline-none focus:border-indigo-400"
                        />

                    </div>


                    <div>

                        <label
                            htmlFor="deployment-model-version"
                            className="text-sm font-medium text-slate-300"
                        >
                            Registered model version
                        </label>

                        <select
                            id="deployment-model-version"
                            value={activeModelVersion}
                            onChange={(event) =>
                                setSelectedModelVersion(event.target.value)
                            }
                            disabled={modelVersionOptions.length === 0}
                            className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 text-sm text-white outline-none focus:border-indigo-400 disabled:opacity-40"
                        >

                            {modelVersionOptions.length === 0 && (
                                <option value="">
                                    No deployable model versions
                                </option>
                            )}

                            {modelVersionOptions.map((option) => (

                                <option
                                    key={option.key}
                                    value={option.key}
                                >
                                    {option.displayName}
                                </option>

                            ))}

                        </select>

                    </div>


                    <div>

                        <label
                            htmlFor="deployment-environment"
                            className="text-sm font-medium text-slate-300"
                        >
                            Environment
                        </label>

                        <select
                            id="deployment-environment"
                            value={environment}
                            onChange={(event) =>
                                setEnvironment(
                                    event.target.value as DeploymentEnvironment,
                                )
                            }
                            className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 text-sm text-white outline-none focus:border-indigo-400"
                        >

                            <option value="development">Development</option>
                            <option value="staging">Staging</option>
                            <option value="production">Production</option>

                        </select>

                    </div>

                    <div>
                        <label
                            htmlFor="deployment-resource-profile"
                            className="text-sm font-medium text-slate-300"
                        >
                            Resource profile
                        </label>

                        <select
                            id="deployment-resource-profile"
                            value={resourceProfile}
                            onChange={(event) =>
                                setResourceProfile(
                                    event.target.value as DeploymentResourceProfile,
                                )
                            }
                            className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 text-sm text-white outline-none focus:border-indigo-400"
                        >
                            <option value="small">
                                Small — 512 MB RAM · 0.5 CPU · 64 PIDs
                            </option>

                            <option value="standard">
                                Standard — 1 GB RAM · 1 CPU · 128 PIDs
                            </option>

                            <option value="large">
                                Large — 2 GB RAM · 2 CPUs · 256 PIDs
                            </option>
                        </select>

                        <p className="mt-2 text-xs text-slate-500">
                            Resource limits are enforced on the serving container.
                        </p>
                    </div>


                    <div>

                        <label
                            htmlFor="deployment-description"
                            className="text-sm font-medium text-slate-300"
                        >
                            Description
                        </label>

                        <input
                            id="deployment-description"
                            value={description}
                            onChange={(event) =>
                                setDescription(event.target.value)
                            }
                            placeholder="Optional deployment description"
                            maxLength={2000}
                            className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 text-sm text-white outline-none focus:border-indigo-400"
                        />

                    </div>


                    <div className="lg:col-span-2">

                        <button
                            type="submit"
                            disabled={
                                creating ||
                                loading ||
                                modelVersionOptions.length === 0 ||
                                !deploymentName.trim()
                            }
                            className="rounded-lg bg-indigo-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            {creating ? "Creating..." : "Create deployment"}
                        </button>

                    </div>

                </form>

            </div>


            {/* DEPLOYMENT LIST */}

            <div className="space-y-5">

                <div className="flex flex-wrap items-center justify-between gap-3">

                    <div>

                        <h3 className="text-lg font-semibold">
                            Deployments
                        </h3>

                        <p className="mt-1 text-sm text-slate-500">
                            Manage configured and active model deployments.
                        </p>

                    </div>

                    <p className="text-xs text-slate-500">
                        {activeCount} active or transitioning
                    </p>

                </div>


                {loading && (

                    <div className="rounded-xl border border-white/10 p-10 text-center text-sm text-slate-500">
                        Loading deployments...
                    </div>

                )}


                {!loading && deployments.length === 0 && (

                    <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-10 text-center">

                        <p className="font-medium text-slate-300">
                            No deployments yet
                        </p>

                        <p className="mt-2 text-sm text-slate-500">
                            Create a deployment from one of your registered model versions.
                        </p>

                    </div>

                )}


                {!loading && deployments.map((deployment) => {

                    const isWorking = workingDeploymentId === deployment.id;
                    const isTransitioning = (
                        deployment.status === "starting" ||
                        deployment.status === "stopping"
                    );

                    const deploymentHealth = health[deployment.id];
                    const runtimeMetrics = deploymentMetrics[deployment.id];
                    const runtimeLogs = deploymentLogs[deployment.id];

                    return (

                        <div
                            key={deployment.id}
                            className="rounded-xl border border-white/10 bg-white/[0.025] p-5 sm:p-6"
                        >

                            {/* DEPLOYMENT HEADER */}

                            <div className="flex flex-wrap items-start justify-between gap-4">

                                <div className="min-w-0">

                                    <div className="flex flex-wrap items-center gap-3">

                                        <h4 className="break-all text-lg font-semibold text-white">
                                            {deployment.name}
                                        </h4>

                                        <StatusBadge status={deployment.status} />

                                    </div>

                                    <p className="mt-2 text-xs text-slate-500">
                                        {formatEnvironment(deployment.environment)}
                                        {" · "}
                                        Created {formatDate(deployment.created_at)}
                                    </p>

                                </div>

                                <div className="text-right">

                                    <p className="text-xs text-slate-500">
                                        Model version
                                    </p>

                                    <p className="mt-1 font-mono text-sm text-indigo-300">
                                        {deployment.model_name} · v{deployment.model_version}
                                    </p>

                                </div>

                            </div>


                            {/* DETAILS */}

                            <div className="mt-5 grid gap-4 sm:grid-cols-3">

                                <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

                                    <p className="text-xs text-slate-500">
                                        Model URI
                                    </p>

                                    <p className="mt-2 break-all font-mono text-xs text-slate-300">
                                        {deployment.model_uri}
                                    </p>

                                </div>


                                <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">
                                    <p className="text-xs text-slate-500">
                                        Resource allocation
                                    </p>

                                    <p className="mt-2 text-sm font-semibold text-indigo-300 capitalize">
                                        {deployment.resource_profile}
                                    </p>

                                    <p className="mt-1 text-xs text-slate-400">
                                        {deployment.resource_profile === "small" &&
                                            "512 MB RAM · 0.5 CPU · 64 PIDs"}

                                        {deployment.resource_profile === "standard" &&
                                            "1 GB RAM · 1 CPU · 128 PIDs"}

                                        {deployment.resource_profile === "large" &&
                                            "2 GB RAM · 2 CPUs · 256 PIDs"}
                                    </p>
                                </div>


                                <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

                                    <p className="text-xs text-slate-500">
                                        Runtime
                                    </p>

                                    <p className="mt-2 text-sm text-slate-300">
                                        {deployment.started_at
                                            ? `Last started: ${formatDate(deployment.started_at)}`
                                            : "Not started"}
                                    </p>

                                    {deployment.stopped_at && (
                                        <p className="mt-1 text-xs text-slate-500">
                                            Last stopped: {formatDate(deployment.stopped_at)}
                                        </p>
                                    )}

                                </div>

                            </div>


                            {/* ENDPOINT */}

                            {deployment.status === "running" && deployment.endpoint_path && (

                                <div className="mt-4 rounded-lg border border-emerald-400/20 bg-emerald-400/[0.04] p-4">

                                    <div className="flex flex-wrap items-center justify-between gap-3">

                                        <div className="min-w-0">

                                            <p className="text-xs font-medium text-emerald-300">
                                                Prediction endpoint
                                            </p>

                                            <p className="mt-2 break-all font-mono text-xs text-slate-300">
                                                {deployment.endpoint_path}
                                            </p>

                                        </div>


                                        <button
                                            type="button"
                                            onClick={() => void handleCopyEndpoint(deployment)}
                                            className="shrink-0 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/5"
                                        >
                                            Copy path
                                        </button>

                                    </div>


                                    {deploymentHealth && (

                                        <p className="mt-3 text-xs">
                                            <span className={
                                                deploymentHealth.ready
                                                    ? "text-emerald-300"
                                                    : "text-amber-300"
                                            }>
                                                {deploymentHealth.ready
                                                    ? "Health check: Ready"
                                                    : "Health check: Not ready"}
                                            </span>
                                        </p>

                                    )}

                                </div>

                            )}


                            {/* ERROR DETAILS */}

                            {deployment.last_error && (

                                <div className="mt-4 rounded-lg border border-red-400/20 bg-red-400/[0.04] p-4">

                                    <p className="text-xs font-semibold text-red-300">
                                        Last runtime error
                                    </p>

                                    <p className="mt-2 break-words text-xs leading-5 text-slate-400">
                                        {deployment.last_error}
                                    </p>

                                </div>

                            )}


                            {/* ACTIONS */}

                            <div className="mt-5 flex flex-wrap gap-2">

                                {(deployment.status === "configured" ||
                                    deployment.status === "stopped" ||
                                    deployment.status === "failed") && (

                                        <button
                                            type="button"
                                            onClick={() => void handleAction(deployment, "start")}
                                            disabled={isWorking || isTransitioning}
                                            className="rounded-lg bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-40"
                                        >
                                            {isWorking ? "Working..." : "Start"}
                                        </button>

                                    )}


                                {deployment.status === "running" && (

                                    <>

                                        <button
                                            type="button"
                                            onClick={() => void handleAction(deployment, "restart")}
                                            disabled={isWorking}
                                            className="rounded-lg border border-indigo-400/20 px-4 py-2.5 text-xs font-semibold text-indigo-300 transition hover:bg-indigo-400/10 disabled:opacity-40"
                                        >
                                            {isWorking ? "Working..." : "Restart"}
                                        </button>


                                        <button
                                            type="button"
                                            onClick={() => void handleAction(deployment, "stop")}
                                            disabled={isWorking}
                                            className="rounded-lg border border-amber-400/20 px-4 py-2.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-400/10 disabled:opacity-40"
                                        >
                                            Stop
                                        </button>


                                        <button
                                            type="button"
                                            onClick={() => void handleHealthCheck(deployment)}
                                            disabled={isWorking}
                                            className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
                                        >
                                            Check health
                                        </button>


                                        <button
                                            type="button"
                                            onClick={() => openPredictionTester(deployment)}
                                            disabled={isWorking}
                                            className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
                                        >
                                            Test endpoint
                                        </button>

                                    </>

                                )}


                                <button
                                    type="button"
                                    onClick={() => handleToggleObservability(deployment)}
                                    disabled={isWorking}
                                    className="rounded-lg border border-cyan-400/20 px-4 py-2.5 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-400/10 disabled:opacity-40"
                                >
                                    {observabilityOpen[deployment.id]
                                        ? "Hide observability"
                                        : "Runtime observability"}
                                </button>


                                {deployment.status === "configured" && (

                                    <button
                                        type="button"
                                        onClick={() => void handleAction(deployment, "stop")}
                                        disabled={isWorking}
                                        className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-400 transition hover:bg-white/5 disabled:opacity-40"
                                    >
                                        Mark stopped
                                    </button>

                                )}


                                {deployment.status === "failed" && (

                                    <button
                                        type="button"
                                        onClick={() => void handleAction(deployment, "stop")}
                                        disabled={isWorking}
                                        className="rounded-lg border border-white/10 px-4 py-2.5 text-xs font-semibold text-slate-400 transition hover:bg-white/5 disabled:opacity-40"
                                    >
                                        Clear failed state
                                    </button>

                                )}


                                {deployment.status === "stopped" && (

                                    <button
                                        type="button"
                                        onClick={() => void handleAction(deployment, "delete")}
                                        disabled={isWorking}
                                        className="rounded-lg border border-red-400/20 px-4 py-2.5 text-xs font-semibold text-red-300 transition hover:bg-red-400/10 disabled:opacity-40"
                                    >
                                        Delete
                                    </button>

                                )}


                                {isTransitioning && (

                                    <span className="self-center text-xs text-amber-300">
                                        Runtime transition in progress...
                                    </span>

                                )}

                            </div>


                            {/* RUNTIME OBSERVABILITY */}

                            {observabilityOpen[deployment.id] && (

                                <div className="mt-6 space-y-5 border-t border-white/10 pt-5">

                                    <div className="flex flex-wrap items-center justify-between gap-3">

                                        <div>
                                            <h5 className="font-semibold text-white">
                                                Runtime observability
                                            </h5>

                                            <p className="mt-1 text-xs text-slate-500">
                                                CPU and memory metrics refresh every 5 seconds
                                                while this panel is open.
                                            </p>
                                        </div>

                                        <div className="flex flex-wrap gap-2">

                                            <button
                                                type="button"
                                                onClick={() =>
                                                    void handleRefreshMetrics(deployment.id)
                                                }
                                                className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:bg-white/5"
                                            >
                                                Refresh metrics
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() =>
                                                    void handleRefreshLogs(deployment.id)
                                                }
                                                disabled={logsLoadingId === deployment.id}
                                                className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:bg-white/5 disabled:opacity-40"
                                            >
                                                {logsLoadingId === deployment.id
                                                    ? "Loading logs..."
                                                    : "Refresh logs"}
                                            </button>

                                        </div>

                                    </div>


                                    {/* RESOURCE METRICS */}

                                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">

                                        <MetricCard
                                            label="CPU utilization"
                                            value={
                                                runtimeMetrics?.cpu_percent != null
                                                    ? `${runtimeMetrics.cpu_percent.toFixed(2)}%`
                                                    : "—"
                                            }
                                        />

                                        <MetricCard
                                            label="Memory usage"
                                            value={
                                                runtimeMetrics
                                                    ? `${formatBytes(runtimeMetrics.memory_usage_bytes)} / ${formatBytes(runtimeMetrics.memory_limit_bytes)}`
                                                    : "—"
                                            }
                                        />

                                        <MetricCard
                                            label="Processes"
                                            value={
                                                runtimeMetrics?.pids_current != null
                                                    ? `${runtimeMetrics.pids_current} / ${runtimeMetrics.pids_limit ?? "—"}`
                                                    : "—"
                                            }
                                        />

                                        <MetricCard
                                            label="Network traffic"
                                            value={
                                                runtimeMetrics
                                                    ? `RX ${formatBytes(runtimeMetrics.network_rx_bytes)} / TX ${formatBytes(runtimeMetrics.network_tx_bytes)}`
                                                    : "—"
                                            }
                                        />

                                    </div>


                                    {/* MEMORY UTILIZATION */}

                                    {runtimeMetrics?.available &&
                                        runtimeMetrics.memory_percent != null && (

                                            <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

                                                <div className="flex items-center justify-between gap-3">

                                                    <p className="text-xs font-medium text-slate-400">
                                                        Memory utilization
                                                    </p>

                                                    <p className="text-xs font-semibold text-indigo-300">
                                                        {runtimeMetrics.memory_percent.toFixed(2)}%
                                                    </p>

                                                </div>

                                                <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">

                                                    <div
                                                        className="h-full rounded-full bg-indigo-400 transition-all duration-500"
                                                        style={{
                                                            width: `${Math.min(
                                                                Math.max(runtimeMetrics.memory_percent, 0),
                                                                100,
                                                            )}%`,
                                                        }}
                                                    />

                                                </div>

                                            </div>

                                        )}


                                    {/* RUNTIME STATUS */}

                                    <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

                                        <div className="flex flex-wrap items-center justify-between gap-3">

                                            <div>
                                                <p className="text-xs text-slate-500">
                                                    Container state
                                                </p>

                                                <p className="mt-1 text-sm font-semibold capitalize text-white">
                                                    {runtimeMetrics?.runtime_state ?? "Not available"}
                                                </p>
                                            </div>

                                            <div>
                                                <p className="text-xs text-slate-500">
                                                    Container health
                                                </p>

                                                <p className="mt-1 text-sm font-semibold capitalize text-white">
                                                    {runtimeMetrics?.health ?? "Unknown"}
                                                </p>
                                            </div>

                                            <div>
                                                <p className="text-xs text-slate-500">
                                                    Readiness
                                                </p>

                                                <p className={
                                                    runtimeMetrics?.ready
                                                        ? "mt-1 text-sm font-semibold text-emerald-300"
                                                        : "mt-1 text-sm font-semibold text-amber-300"
                                                }>
                                                    {runtimeMetrics?.ready ? "Ready" : "Not ready"}
                                                </p>
                                            </div>

                                            <div>
                                                <p className="text-xs text-slate-500">
                                                    Last sample
                                                </p>

                                                <p className="mt-1 text-xs text-slate-300">
                                                    {runtimeMetrics?.sampled_at
                                                        ? formatDate(runtimeMetrics.sampled_at)
                                                        : "—"}
                                                </p>
                                            </div>

                                        </div>

                                        {!runtimeMetrics?.available && (
                                            <p className="mt-3 text-xs text-slate-500">
                                                Live resource metrics are available when the serving
                                                container is running.
                                            </p>
                                        )}

                                    </div>


                                    {/* CONTAINER LOGS */}

                                    <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

                                        <div className="flex flex-wrap items-center justify-between gap-3">

                                            <div>
                                                <h6 className="text-sm font-semibold text-white">
                                                    Container logs
                                                </h6>

                                                <p className="mt-1 text-xs text-slate-500">
                                                    Latest 200 stdout and stderr lines, with timestamps.
                                                </p>
                                            </div>

                                            {runtimeLogs?.retrieved_at && (
                                                <p className="text-xs text-slate-500">
                                                    Retrieved {formatDate(runtimeLogs.retrieved_at)}
                                                </p>
                                            )}

                                        </div>


                                        <div className="mt-4 max-h-96 overflow-auto rounded-lg border border-white/5 bg-black/30 p-4">

                                            {runtimeLogs?.available ? (

                                                <pre className="whitespace-pre-wrap break-all font-mono text-[11px] leading-5 text-slate-300">
                                                    {runtimeLogs.logs ||
                                                        "The container has not produced any log output yet."}
                                                </pre>

                                            ) : (

                                                <p className="text-xs text-slate-500">
                                                    No serving container logs are available yet.
                                                    Start the deployment to generate logs.
                                                </p>

                                            )}

                                        </div>


                                        {runtimeLogs?.truncated && (
                                            <p className="mt-2 text-xs text-amber-300">
                                                Log output was truncated to the latest 64 KB.
                                            </p>
                                        )}

                                    </div>

                                </div>

                            )}


                            {/* PREDICTION TESTER */}

                            {testDeploymentId === deployment.id && (

                                <div className="mt-6 border-t border-white/10 pt-5">

                                    <div className="flex flex-wrap items-center justify-between gap-3">

                                        <div>

                                            <h5 className="font-semibold text-white">
                                                Test deployment endpoint
                                            </h5>

                                            <p className="mt-1 text-xs text-slate-500">
                                                Enter a JSON array of records using the model's original input feature names.
                                            </p>

                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                setTestDeploymentId("");
                                                setPredictionResult(null);
                                            }}
                                            className="text-xs text-slate-400 hover:text-white"
                                        >
                                            Close
                                        </button>

                                    </div>


                                    <div className="mt-4 grid gap-4 lg:grid-cols-2">

                                        <div>

                                            <textarea
                                                value={predictionInput}
                                                onChange={(event) =>
                                                    setPredictionInput(event.target.value)
                                                }
                                                rows={12}
                                                spellCheck={false}
                                                className="w-full rounded-lg border border-white/10 bg-[#080b12] p-4 font-mono text-xs leading-6 text-slate-200 outline-none focus:border-indigo-400"
                                            />

                                            <button
                                                type="button"
                                                onClick={() => void handlePredictionTest()}
                                                disabled={predicting}
                                                className="mt-3 w-full rounded-lg bg-indigo-500 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-40"
                                            >
                                                {predicting
                                                    ? "Generating predictions..."
                                                    : "Run deployment prediction"}
                                            </button>

                                        </div>


                                        <div className="min-w-0">

                                            {!predictionResult && (

                                                <div className="flex min-h-64 items-center justify-center rounded-lg border border-dashed border-white/10 p-6 text-center">

                                                    <p className="text-sm text-slate-500">
                                                        Prediction results will appear here.
                                                    </p>

                                                </div>

                                            )}


                                            {predictionResult && (

                                                <div className="space-y-4">

                                                    <div className="grid grid-cols-2 gap-3">

                                                        <MetricCard
                                                            label="Rows predicted"
                                                            value={predictionResult.rows_predicted}
                                                        />

                                                        <MetricCard
                                                            label="Model version"
                                                            value={predictionResult.version}
                                                        />

                                                    </div>


                                                    <div className="max-h-80 overflow-auto rounded-lg border border-white/10 bg-[#080b12] p-4">

                                                        <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-6 text-slate-300">
                                                            {JSON.stringify(
                                                                predictionResult,
                                                                null,
                                                                2,
                                                            )}
                                                        </pre>

                                                    </div>


                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            void navigator.clipboard.writeText(
                                                                JSON.stringify(predictionResult, null, 2),
                                                            )
                                                        }
                                                        className="w-full rounded-lg border border-white/10 px-4 py-2.5 text-xs text-slate-300 transition hover:bg-white/5"
                                                    >
                                                        Copy JSON response
                                                    </button>

                                                </div>

                                            )}

                                        </div>

                                    </div>

                                </div>

                            )}

                        </div>

                    );

                })}

            </div>


            {/* CAPACITY NOTE */}

            <p className="text-xs leading-5 text-slate-600">
                Active deployments consume memory in the local API process.
                The current runtime enforces the MAX_ACTIVE_DEPLOYMENTS limit.
                Stopping a deployment unloads its in-memory model bundle.
            </p>

        </section>

    );
}