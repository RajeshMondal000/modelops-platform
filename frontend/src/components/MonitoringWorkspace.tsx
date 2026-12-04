import {
    useEffect,
    useMemo,
    useState,
} from "react";

import {
    listRegisteredModels,
} from "../services/registry";

import type {
    RegisteredModel,
    ModelVersion,
} from "../services/registry";

import {
    createReferenceBaseline,
    runDriftAnalysis,
    listMonitoringReports,
    getMonitoringReport,
    deleteMonitoringReport,
    clearMonitoringReportsForVersion,
} from "../services/monitoring";

import type {
    MonitoringReport,
    MonitoringReportList,
} from "../services/monitoring";

import {
    getInferenceTelemetrySummary,
    deleteInferenceTelemetryForVersion,
} from "../services/telemetry";

import type {
    InferenceTelemetrySummary,
} from "../services/telemetry";

import WorkspaceSectionCard from "./WorkspaceSectionCard";
import MonitoringAnalyticsCharts from "./MonitoringAnalyticsCharts";

function getErrorMessage(error: unknown): string {

    return error instanceof Error
        ? error.message
        : "An unexpected error occurred.";
}


function formatDate(value: string | undefined): string {

    if (!value) return "—";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "—";
    }

    return date.toLocaleString();
}


function formatMethod(value: string): string {

    if (value === "smoothed_categorical_psi") {
        return "Smoothed categorical PSI";
    }

    if (value === "psi") {
        return "Population Stability Index";
    }

    return value.replaceAll("_", " ");
}


function formatPercentage(value: number): string {

    return `${(value * 100).toFixed(2)}%`;
}


function getReadyVersions(
    model: RegisteredModel | undefined,
): ModelVersion[] {

    if (!model) return [];

    return [...model.versions]
        .filter(version =>
            version.status === "READY" &&
            version.tags?.["modelops.lifecycle_status"] !== "archived",
        )
        .sort(
            (a, b) =>
                Number(b.version) - Number(a.version),
        );
}


function getStatusClasses(driftDetected: boolean): string {

    return driftDetected
        ? "border-red-400/20 bg-red-400/10 text-red-300"
        : "border-emerald-400/20 bg-emerald-400/10 text-emerald-300";
}


function getStatusLabel(driftDetected: boolean): string {

    return driftDetected
        ? "Drift detected"
        : "No drift detected";
}


function MetricCard({
    label,
    value,
    description,
    accent = "text-white",
}: {
    label: string;
    value: string;
    description: string;
    accent?: string;
}) {

    return (

        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">

            <p className="text-sm text-slate-500">
                {label}
            </p>

            <p className={`mt-3 text-3xl font-bold tracking-tight tabular-nums ${accent}`}>
                {value}
            </p>

            <p className="mt-2 text-xs text-slate-500">
                {description}
            </p>

        </div>

    );
}


/**
 * Feature-level PSI visualization.
 *
 * Uses native CSS bars, so no charting dependency is required.
 */
function FeatureDriftChart({
    report,
}: {
    report: MonitoringReport;
}) {

    const features = useMemo(() => {

        return Object.entries(report.column_results)
            .sort(
                ([, a], [, b]) =>
                    b.drift_score - a.drift_score,
            );

    }, [report.column_results]);


    const maxScore = Math.max(
        0.2,
        ...features.map(([, result]) => result.drift_score),
    );


    if (features.length === 0) {

        return (

            <div className="p-10 text-center text-sm text-slate-500">
                No feature-level metrics are available.
            </div>

        );

    }


    return (

        <div className="space-y-5">

            <div className="flex flex-wrap items-center gap-5 text-xs text-slate-500">

                <span className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-indigo-400" />
                    PSI score
                </span>

                <span className="flex items-center gap-2">
                    <span className="h-3 border-l-2 border-dashed border-amber-400" />
                    Drift threshold: 0.1
                </span>

            </div>


            {features.map(([column, result]) => {

                const barWidth = Math.min(
                    100,
                    (result.drift_score / maxScore) * 100,
                );

                const thresholdPosition = Math.min(
                    100,
                    (result.threshold / maxScore) * 100,
                );

                const barColor = result.drift_detected
                    ? "bg-red-400"
                    : "bg-indigo-400";


                return (

                    <div
                        key={column}
                        className="grid gap-2 sm:grid-cols-[150px_minmax(0,1fr)_100px] sm:items-center"
                    >

                        <div className="min-w-0">

                            <p
                                className="truncate text-sm font-medium text-slate-200"
                                title={column}
                            >
                                {column}
                            </p>

                            <p className="mt-1 text-[11px] text-slate-600">
                                {formatMethod(result.method)}
                            </p>

                        </div>


                        <div className="relative h-3 overflow-visible rounded-full bg-white/[0.07]">

                            <div
                                className={`absolute left-0 top-0 h-3 rounded-full transition-all ${barColor}`}
                                style={{
                                    width: `${barWidth}%`,
                                }}
                            />

                            <div
                                className="absolute -top-1 h-5 border-l-2 border-dashed border-amber-400"
                                style={{
                                    left: `${thresholdPosition}%`,
                                }}
                                title={`Threshold: ${result.threshold}`}
                            />

                        </div>


                        <div className="flex items-center justify-between gap-2 sm:justify-end">

                            <span className="font-mono text-xs tabular-nums text-slate-300">
                                {result.drift_score.toFixed(4)}
                            </span>

                            <span
                                className={`text-[10px] font-semibold uppercase tracking-wide ${result.drift_detected
                                    ? "text-red-400"
                                    : "text-emerald-400"
                                    }`}
                            >
                                {result.drift_detected
                                    ? "Drift"
                                    : "Stable"}
                            </span>

                        </div>

                    </div>

                );

            })}

        </div>

    );
}


function MonitoringWorkspace() {

    // -----------------------------------
    // STATE
    // -----------------------------------

    const [models, setModels] = useState<RegisteredModel[]>([]);

    const [selectedModelName, setSelectedModelName] =
        useState("");

    const [selectedVersion, setSelectedVersion] =
        useState("");


    const [lookbackDays, setLookbackDays] =
        useState(7);


    const [reports, setReports] =
        useState<MonitoringReportList["items"]>([]);

    const [selectedReportId, setSelectedReportId] =
        useState("");

    const [activeReport, setActiveReport] =
        useState<MonitoringReport | null>(null);


    const [loadingModels, setLoadingModels] =
        useState(true);

    const [loadingHistory, setLoadingHistory] =
        useState(false);

    const [loadingReport, setLoadingReport] =
        useState(false);

    const [runningDrift, setRunningDrift] =
        useState(false);

    const [creatingBaseline, setCreatingBaseline] =
        useState(false);

    const [refreshing, setRefreshing] =
        useState(false);


    const [historyRefresh, setHistoryRefresh] =
        useState(0);

    const [deletingReportId, setDeletingReportId] =
        useState("");

    const [clearingReports, setClearingReports] =
        useState(false);

    const [clearingTelemetry, setClearingTelemetry] =
        useState(false);

    const [telemetrySummary, setTelemetrySummary] =
        useState<InferenceTelemetrySummary | null>(null);


    const [error, setError] =
        useState<string | null>(null);

    const [notice, setNotice] =
        useState<string | null>(null);


    // -----------------------------------
    // SELECTED MODEL / VERSION
    // -----------------------------------

    const selectedModel = useMemo(
        () =>
            models.find(
                model => model.name === selectedModelName,
            ),
        [models, selectedModelName],
    );


    const availableVersions = useMemo(
        () => getReadyVersions(selectedModel),
        [selectedModel],
    );


    const selectedVersionData = useMemo(
        () =>
            availableVersions.find(
                version => version.version === selectedVersion,
            ),
        [availableVersions, selectedVersion],
    );


    const hasBaseline = Boolean(
        selectedVersionData?.tags?.["modelops.reference_artifact_uri"]
        && selectedVersionData?.tags?.["modelops.reference_artifact_sha256"],
    );


    const baselineRows = Number(
        selectedVersionData?.tags?.["modelops.reference_rows"] ?? 0,
    );


    // -----------------------------------
    // INITIAL MODEL LOADING
    // -----------------------------------

    useEffect(() => {

        let cancelled = false;

        async function loadModels() {

            setLoadingModels(true);
            setError(null);

            try {

                const result = await listRegisteredModels();

                if (cancelled) return;

                setModels(result.items);

                const firstModel = result.items.find(
                    model => getReadyVersions(model).length > 0,
                );

                if (firstModel) {

                    const firstVersion = getReadyVersions(
                        firstModel,
                    )[0];

                    setSelectedModelName(firstModel.name);
                    setSelectedVersion(firstVersion.version);

                }

            } catch (err) {

                if (!cancelled) {
                    setError(getErrorMessage(err));
                }

            } finally {

                if (!cancelled) {
                    setLoadingModels(false);
                }

            }
        }

        void loadModels();

        return () => {
            cancelled = true;
        };

    }, []);


    // -----------------------------------
    // LOAD REPORT HISTORY
    // -----------------------------------

    useEffect(() => {

        if (!selectedModelName || !selectedVersion) {
            return;
        }

        let cancelled = false;

        async function loadHistory() {

            setLoadingHistory(true);

            try {

                const [result, telemetry] = await Promise.all([

                    listMonitoringReports(
                        selectedModelName,
                        Number(selectedVersion),
                        50,
                    ),

                    getInferenceTelemetrySummary(
                        selectedModelName,
                        Number(selectedVersion),
                    ),

                ]);

                if (cancelled) return;

                setReports(result.items);
                setTelemetrySummary(telemetry);

                // Select the newest report automatically.
                setSelectedReportId(
                    result.items[0]?.id ?? "",
                );

            } catch (err) {

                if (!cancelled) {
                    setError(getErrorMessage(err));
                }

            } finally {

                if (!cancelled) {
                    setLoadingHistory(false);
                }

            }
        }

        void loadHistory();

        return () => {
            cancelled = true;
        };

    }, [
        selectedModelName,
        selectedVersion,
        historyRefresh,
    ]);


    // -----------------------------------
    // LOAD SELECTED REPORT DETAILS
    // -----------------------------------

    useEffect(() => {

        if (!selectedReportId) {
            return;
        }

        let cancelled = false;

        async function loadReport() {

            setLoadingReport(true);

            try {

                const result = await getMonitoringReport(
                    selectedReportId,
                );

                if (!cancelled) {
                    setActiveReport(result);
                }

            } catch (err) {

                if (!cancelled) {
                    setActiveReport(null);
                    setError(getErrorMessage(err));
                }

            } finally {

                if (!cancelled) {
                    setLoadingReport(false);
                }

            }
        }

        void loadReport();

        return () => {
            cancelled = true;
        };

    }, [selectedReportId]);


    // -----------------------------------
    // DERIVED DISPLAY STATE
    // -----------------------------------

    const visibleReports =
        selectedModelName && selectedVersion ? reports : [];

    const visibleActiveReport =
        selectedModelName && selectedVersion && selectedReportId
            ? activeReport
            : null;

    const visibleTelemetrySummary =
        selectedModelName && selectedVersion
            ? telemetrySummary
            : null;


    // -----------------------------------
    // MODEL SELECTION
    // -----------------------------------

    function handleModelChange(name: string) {

        const model = models.find(
            item => item.name === name,
        );

        const latestVersion = getReadyVersions(
            model,
        )[0];

        setSelectedModelName(name);
        setSelectedVersion(
            latestVersion?.version ?? "",
        );

        setSelectedReportId("");
        setActiveReport(null);
        setReports([]);
        setTelemetrySummary(null);

        setError(null);
        setNotice(null);
    }


    function handleVersionChange(version: string) {

        setSelectedVersion(version);

        setSelectedReportId("");
        setActiveReport(null);
        setReports([]);
        setTelemetrySummary(null);

        setError(null);
        setNotice(null);
    }


    // -----------------------------------
    // REFRESH WORKSPACE
    // -----------------------------------

    async function handleRefresh() {

        setRefreshing(true);
        setError(null);

        try {

            const result = await listRegisteredModels();

            setModels(result.items);

            setHistoryRefresh(value => value + 1);

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setRefreshing(false);

        }
    }


    async function handleDeleteReport(reportId: string) {

        if (!selectedModelName || !selectedVersion) return;

        const confirmed = window.confirm(
            "Permanently delete this monitoring report?",
        );

        if (!confirmed) return;

        setDeletingReportId(reportId);
        setError(null);
        setNotice(null);

        try {

            await deleteMonitoringReport(reportId);

            if (selectedReportId === reportId) {
                setSelectedReportId("");
                setActiveReport(null);
            }

            setNotice("Monitoring report deleted.");

            setHistoryRefresh(value => value + 1);

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setDeletingReportId("");

        }
    }


    async function handleClearMonitoringHistory() {

        if (!selectedModelName || !selectedVersion) return;

        const confirmed = window.confirm(
            `Delete all monitoring reports for ${selectedModelName} version ${selectedVersion}?\n\n` +
            "This cannot be undone.",
        );

        if (!confirmed) return;

        setClearingReports(true);
        setError(null);
        setNotice(null);

        try {

            const result = await clearMonitoringReportsForVersion(
                selectedModelName,
                Number(selectedVersion),
            );

            setSelectedReportId("");
            setActiveReport(null);

            setNotice(
                `${result.deleted_reports} monitoring report(s) deleted.`,
            );

            setHistoryRefresh(value => value + 1);

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setClearingReports(false);

        }
    }


    async function handleClearInferenceTelemetry() {

        if (!selectedModelName || !selectedVersion) return;

        const batchCount = visibleTelemetrySummary?.batch_count ?? 0;

        if (batchCount === 0) return;

        const confirmed = window.confirm(
            `Delete all ${batchCount} inference batch(es) for ` +
            `${selectedModelName} version ${selectedVersion}?\n\n` +
            "This telemetry is used for future drift analysis. " +
            "You will need to generate new predictions to build a new current-data window.",
        );

        if (!confirmed) return;

        setClearingTelemetry(true);
        setError(null);
        setNotice(null);

        try {

            const result = await deleteInferenceTelemetryForVersion(
                selectedModelName,
                Number(selectedVersion),
            );

            const updatedSummary = await getInferenceTelemetrySummary(
                selectedModelName,
                Number(selectedVersion),
            );

            setTelemetrySummary(updatedSummary);

            setNotice(
                `${result.deleted_batches} inference batch(es) and ` +
                `${result.deleted_records} prediction record(s) deleted.`,
            );

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setClearingTelemetry(false);

        }
    }


    // -----------------------------------
    // CREATE REFERENCE BASELINE
    // -----------------------------------

    async function handleCreateBaseline() {

        if (!selectedModelName || !selectedVersion) {
            setError("Select a registered model version first.");
            return;
        }

        setCreatingBaseline(true);
        setError(null);
        setNotice(null);

        try {

            const result = await createReferenceBaseline(
                selectedModelName,
                Number(selectedVersion),
            );

            setNotice(
                result.created
                    ? `Reference baseline created with ${result.reference_rows.toLocaleString()} held-out records.`
                    : result.message ?? "Reference baseline already exists.",
            );

            // Refresh model metadata to pick up the new MLflow tags.
            const modelsResult = await listRegisteredModels();

            setModels(modelsResult.items);

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setCreatingBaseline(false);

        }
    }


    // -----------------------------------
    // RUN DRIFT ANALYSIS
    // -----------------------------------

    async function handleRunDrift() {

        if (!selectedModelName || !selectedVersion) {
            setError("Select a registered model version first.");
            return;
        }

        if (!hasBaseline) {
            setError("Create a reference baseline before running drift analysis.");
            return;
        }

        setRunningDrift(true);
        setError(null);
        setNotice(null);

        try {

            const result = await runDriftAnalysis(
                selectedModelName,
                Number(selectedVersion),
                lookbackDays,
            );

            setNotice(
                result.drift_detected
                    ? `Drift analysis completed. ${result.drifted_columns_count} feature(s) show drift.`
                    : "Drift analysis completed. No significant feature drift detected.",
            );

            setSelectedReportId(result.id);

            setHistoryRefresh(value => value + 1);

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setRunningDrift(false);

        }
    }


    // -----------------------------------
    // DERIVED REPORT DATA
    // -----------------------------------

    const stableFeatures = visibleActiveReport
        ? visibleActiveReport.total_columns - visibleActiveReport.drifted_columns_count
        : 0;


    // -----------------------------------
    // RENDER
    // -----------------------------------

    return (

        <section className="space-y-8">

            {/* HEADER */}

            <WorkspaceSectionCard
                eyebrow="MODEL OBSERVABILITY"
                title="Monitoring dashboard"
                description="Track feature distribution changes, analyse prediction drift, configure reference baselines, inspect inference telemetry and review historical monitoring reports for registered models."
                imageSrc="/images/modelops-monitoring.webp"
                imageAlt="Model monitoring, data drift and performance analytics"
            />


            {/* ERROR */}

            {error && (

                <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-4">

                    <p className="text-sm font-semibold text-red-400">
                        Monitoring request failed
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


            {/* MODEL CONTROLS */}

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6">

                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">

                    <div>
                        <h3 className="text-lg font-semibold">
                            Monitoring Configuration
                        </h3>

                        <p className="mt-1 text-sm text-slate-500">
                            Choose a registered model version and monitoring window.
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={handleRefresh}
                        disabled={refreshing || loadingModels}
                        className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
                    >
                        {refreshing ? "Refreshing..." : "Refresh"}
                    </button>

                </div>


                {loadingModels ? (

                    <div className="py-8 text-center text-sm text-slate-500">
                        Loading registered models...
                    </div>

                ) : models.length === 0 ? (

                    <div className="rounded-lg border border-white/10 bg-white/[0.02] p-6">

                        <p className="font-medium text-slate-300">
                            No registered models found
                        </p>

                        <p className="mt-2 text-sm text-slate-500">
                            Register a trained model before configuring monitoring.
                        </p>

                    </div>

                ) : (

                    <div className="grid gap-5 lg:grid-cols-4">

                        {/* MODEL */}

                        <div className="lg:col-span-1">

                            <label
                                htmlFor="monitor-model"
                                className="text-xs font-medium uppercase tracking-wider text-slate-500"
                            >
                                Registered model
                            </label>

                            <select
                                id="monitor-model"
                                value={selectedModelName}
                                onChange={event =>
                                    handleModelChange(event.target.value)
                                }
                                className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-3 py-3 text-sm text-slate-200 outline-none focus:border-indigo-400"
                            >

                                {models.map(model => (

                                    <option
                                        key={model.name}
                                        value={model.name}
                                    >
                                        {model.name}
                                    </option>

                                ))}

                            </select>

                        </div>


                        {/* VERSION */}

                        <div>

                            <label
                                htmlFor="monitor-version"
                                className="text-xs font-medium uppercase tracking-wider text-slate-500"
                            >
                                Model version
                            </label>

                            <select
                                id="monitor-version"
                                value={selectedVersion}
                                onChange={event =>
                                    handleVersionChange(event.target.value)
                                }
                                disabled={availableVersions.length === 0}
                                className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-3 py-3 text-sm text-slate-200 outline-none focus:border-indigo-400 disabled:opacity-40"
                            >

                                {availableVersions.map(version => (

                                    <option
                                        key={version.version}
                                        value={version.version}
                                    >
                                        Version {version.version}
                                    </option>

                                ))}

                            </select>

                        </div>


                        {/* LOOKBACK */}

                        <div>

                            <label
                                htmlFor="monitor-lookback"
                                className="text-xs font-medium uppercase tracking-wider text-slate-500"
                            >
                                Lookback window
                            </label>

                            <select
                                id="monitor-lookback"
                                value={lookbackDays}
                                onChange={event =>
                                    setLookbackDays(
                                        Number(event.target.value),
                                    )
                                }
                                className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-3 py-3 text-sm text-slate-200 outline-none focus:border-indigo-400"
                            >

                                <option value={1}>Last 24 hours</option>
                                <option value={3}>Last 3 days</option>
                                <option value={7}>Last 7 days</option>
                                <option value={14}>Last 14 days</option>
                                <option value={30}>Last 30 days</option>
                                <option value={60}>Last 60 days</option>
                                <option value={90}>Last 90 days</option>

                            </select>

                        </div>


                        {/* RUN */}

                        <div className="flex items-end">

                            <button
                                onClick={handleRunDrift}
                                disabled={
                                    runningDrift ||
                                    loadingModels ||
                                    !selectedVersion ||
                                    !hasBaseline
                                }
                                className="w-full rounded-lg bg-indigo-500 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                                {runningDrift
                                    ? "Analyzing..."
                                    : "Run Drift Analysis"}
                            </button>

                        </div>

                    </div>

                )}

            </div>


            {/* BASELINE STATUS */}

            {selectedVersionData && (

                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-5">

                    <div>

                        <p className="text-sm font-semibold text-slate-200">
                            Reference Baseline
                        </p>

                        {hasBaseline ? (

                            <div className="mt-2 flex flex-wrap items-center gap-3">

                                <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-xs font-medium text-emerald-300">
                                    Baseline available
                                </span>

                                <span className="text-xs text-slate-400">
                                    {baselineRows.toLocaleString()} reference records
                                </span>

                                <span className="text-xs text-slate-500">
                                    {selectedVersionData.tags?.["modelops.reference_dataset_role"]?.replaceAll("_", " ")}
                                </span>

                            </div>

                        ) : (

                            <p className="mt-2 text-sm text-amber-300">
                                This version requires a reference baseline.
                            </p>

                        )}

                    </div>


                    {!hasBaseline && (

                        <button
                            onClick={handleCreateBaseline}
                            disabled={creatingBaseline}
                            className="rounded-lg border border-amber-400/20 bg-amber-400/10 px-4 py-2.5 text-sm font-medium text-amber-300 transition hover:bg-amber-400/15 disabled:opacity-40"
                        >
                            {creatingBaseline
                                ? "Creating baseline..."
                                : "Create Reference Baseline"}
                        </button>

                    )}

                </div>

            )}


            {/* EMPTY VERSION STATE */}

            {!loadingModels && selectedModel && availableVersions.length === 0 && (

                <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-5">

                    <p className="font-medium text-amber-300">
                        No ready model versions
                    </p>

                    <p className="mt-1 text-sm text-slate-400">
                        This registered model does not currently contain a READY version.
                    </p>

                </div>

            )}
            {/* MONITORING ANALYTICS */}

            {selectedVersion && (
                <MonitoringAnalyticsCharts
                    reports={visibleReports}
                    activeReport={
                        visibleActiveReport ??
                        visibleReports.find(
                            (report) => report.id === selectedReportId,
                        ) ??
                        null
                    }
                    telemetrySummary={visibleTelemetrySummary}
                />
            )}


            {/* REPORT SUMMARY */}

            {visibleActiveReport && (

                <div className="space-y-5">

                    <div className="flex flex-wrap items-center justify-between gap-3">

                        <div>

                            <h3 className="text-lg font-semibold">
                                Monitoring Overview
                            </h3>

                            <p className="mt-1 text-xs text-slate-500">
                                Generated {formatDate(visibleActiveReport.generated_at)}
                            </p>

                        </div>


                        <span
                            className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${getStatusClasses(visibleActiveReport.drift_detected)}`}
                        >
                            {getStatusLabel(visibleActiveReport.drift_detected)}
                        </span>

                    </div>


                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">

                        <MetricCard
                            label="Drifted features"
                            value={`${visibleActiveReport.drifted_columns_count} / ${visibleActiveReport.total_columns}`}
                            description="Features exceeding the PSI threshold"
                            accent={
                                visibleActiveReport.drift_detected
                                    ? "text-red-400"
                                    : "text-emerald-400"
                            }
                        />

                        <MetricCard
                            label="Drift share"
                            value={formatPercentage(visibleActiveReport.drift_share)}
                            description="Configured overall threshold: 50%"
                            accent={
                                visibleActiveReport.drift_detected
                                    ? "text-red-400"
                                    : "text-emerald-400"
                            }
                        />

                        <MetricCard
                            label="Prediction drift"
                            value={
                                visibleActiveReport.prediction_drift_detected
                                    ? "Detected"
                                    : "Stable"
                            }
                            description="Distribution of model outputs"
                            accent={
                                visibleActiveReport.prediction_drift_detected
                                    ? "text-red-400"
                                    : "text-emerald-400"
                            }
                        />

                        <MetricCard
                            label="Current records"
                            value={visibleActiveReport.current_rows.toLocaleString()}
                            description={`${visibleActiveReport.reference_rows.toLocaleString()} reference records`}
                        />

                    </div>


                    {/* ADDITIONAL REPORT METADATA */}

                    <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-white/10 bg-white/[0.02] px-5 py-4 text-xs text-slate-500">

                        <span>
                            Model: <span className="text-slate-300">{visibleActiveReport.model_name}</span>
                        </span>

                        <span>
                            Version: <span className="text-slate-300">{visibleActiveReport.model_version}</span>
                        </span>

                        <span>
                            Lookback: <span className="text-slate-300">{visibleActiveReport.lookback_days} days</span>
                        </span>

                        <span>
                            Stable features: <span className="text-emerald-300">{stableFeatures}</span>
                        </span>

                        <span>
                            Method: <span className="text-slate-300">PSI</span>
                        </span>

                    </div>


                    {/* FEATURE DRIFT CHART */}

                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6">

                        <div className="mb-7">

                            <h3 className="text-lg font-semibold">
                                Feature-level Drift
                            </h3>

                            <p className="mt-1 text-sm text-slate-500">
                                Features ranked by PSI score. Higher values indicate
                                greater distribution differences.
                            </p>

                        </div>


                        <FeatureDriftChart
                            report={visibleActiveReport}
                        />

                    </div>


                    {/* REPORT DETAILS */}

                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6">

                        <h3 className="text-lg font-semibold">
                            Report Details
                        </h3>

                        <div className="mt-5 grid gap-5 text-sm sm:grid-cols-2">

                            <div>

                                <p className="text-xs text-slate-500">
                                    Report ID
                                </p>

                                <p className="mt-2 break-all font-mono text-xs text-slate-300">
                                    {visibleActiveReport.id}
                                </p>

                            </div>

                            <div>

                                <p className="text-xs text-slate-500">
                                    Analysis window
                                </p>

                                <p className="mt-2 text-slate-300">
                                    {formatDate(visibleActiveReport.window_start)}
                                </p>

                                <p className="mt-1 text-slate-500">
                                    to {formatDate(visibleActiveReport.window_end)}
                                </p>

                            </div>

                        </div>

                    </div>

                </div>

            )}


            {/* REPORT HISTORY */}

            <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">

                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-6">

                    <div>

                        <h3 className="text-lg font-semibold">
                            Monitoring History
                        </h3>

                        <p className="mt-1 text-sm text-slate-500">
                            Previous drift analyses for the selected model version.
                        </p>

                    </div>

                    <div className="flex flex-wrap items-center gap-3">

                        <span className="text-xs text-slate-500">
                            {visibleReports.length} report(s)
                        </span>

                        <button
                            onClick={() => void handleClearMonitoringHistory()}
                            disabled={
                                clearingReports ||
                                visibleReports.length === 0
                            }
                            className="rounded-lg border border-red-400/20 px-3 py-2 text-xs font-medium text-red-300 transition hover:bg-red-400/10 disabled:opacity-40"
                        >
                            {clearingReports ? "Clearing..." : "Clear History"}
                        </button>

                    </div>

                </div>


                {/* INFERENCE TELEMETRY */}

                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 bg-white/[0.015] p-5">

                    <div>

                        <h4 className="text-sm font-semibold text-slate-200">
                            Inference telemetry
                        </h4>

                        <p className="mt-1 text-xs text-slate-500">
                            {visibleTelemetrySummary
                                ? `${visibleTelemetrySummary.batch_count.toLocaleString()} batches · ` +
                                `${visibleTelemetrySummary.record_count.toLocaleString()} prediction records`
                                : "Loading telemetry information..."}
                        </p>

                        {visibleTelemetrySummary && (
                            <p className="mt-1 text-xs text-slate-600">
                                Automatic retention: {visibleTelemetrySummary.retention_days} days

                                {visibleTelemetrySummary.oldest_created_at
                                    ? ` · Oldest: ${formatDate(visibleTelemetrySummary.oldest_created_at)}`
                                    : ""}
                            </p>
                        )}

                    </div>


                    <button
                        onClick={() => void handleClearInferenceTelemetry()}
                        disabled={
                            clearingTelemetry ||
                            !visibleTelemetrySummary ||
                            visibleTelemetrySummary.batch_count === 0
                        }
                        className="rounded-lg border border-red-400/20 px-4 py-2.5 text-xs font-medium text-red-300 transition hover:bg-red-400/10 disabled:opacity-40"
                    >
                        {clearingTelemetry
                            ? "Clearing..."
                            : "Clear Version Telemetry"}
                    </button>

                </div>


                {loadingHistory || loadingReport ? (

                    <div className="p-10 text-center text-sm text-slate-500">
                        {loadingHistory
                            ? "Loading monitoring history..."
                            : "Loading report details..."}
                    </div>

                ) : visibleReports.length === 0 ? (

                    <div className="p-12 text-center">

                        <p className="font-medium text-slate-300">
                            No monitoring reports yet
                        </p>

                        <p className="mt-2 text-sm text-slate-500">
                            {hasBaseline
                                ? "Run your first drift analysis to populate monitoring history."
                                : "Create a reference baseline before running your first analysis."}
                        </p>

                    </div>

                ) : (

                    <div className="overflow-x-auto">

                        <table className="w-full min-w-[850px] text-left text-sm">

                            <thead className="bg-white/[0.03] text-xs uppercase tracking-wider text-slate-500">

                                <tr>
                                    <th className="px-5 py-4">Generated</th>
                                    <th className="px-5 py-4">Samples</th>
                                    <th className="px-5 py-4">Drifted features</th>
                                    <th className="px-5 py-4">Drift share</th>
                                    <th className="px-5 py-4">Prediction</th>
                                    <th className="px-5 py-4">Status</th>
                                    <th className="px-5 py-4">Action</th>
                                </tr>

                            </thead>


                            <tbody className="divide-y divide-white/5">

                                {visibleReports.map(report => (

                                    <tr
                                        key={report.id}
                                        onClick={() => setSelectedReportId(report.id)}
                                        className={`cursor-pointer transition hover:bg-white/[0.04] ${selectedReportId === report.id
                                            ? "bg-indigo-500/[0.07]"
                                            : ""
                                            }`}
                                    >

                                        <td className="whitespace-nowrap px-5 py-4">

                                            <p className="text-slate-200">
                                                {formatDate(report.generated_at)}
                                            </p>

                                            <p className="mt-1 text-[10px] text-slate-600">
                                                {report.id.slice(0, 8)}
                                            </p>

                                        </td>


                                        <td className="whitespace-nowrap px-5 py-4 text-xs tabular-nums text-slate-400">
                                            {report.current_rows.toLocaleString()}
                                            <span className="text-slate-600">
                                                {" / "}{report.reference_rows.toLocaleString()}
                                            </span>
                                        </td>


                                        <td className="px-5 py-4 tabular-nums text-slate-300">
                                            {report.drifted_columns_count} / {report.total_columns}
                                        </td>


                                        <td className="px-5 py-4 tabular-nums text-slate-300">
                                            {formatPercentage(report.drift_share)}
                                        </td>


                                        <td className="px-5 py-4">

                                            <span
                                                className={
                                                    report.prediction_drift_detected
                                                        ? "text-red-400"
                                                        : "text-emerald-400"
                                                }
                                            >
                                                {report.prediction_drift_detected
                                                    ? "Drift"
                                                    : "Stable"}
                                            </span>

                                        </td>


                                        <td className="px-5 py-4">

                                            <span
                                                className={`whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-semibold ${getStatusClasses(report.drift_detected)}`}
                                            >
                                                {report.drift_detected
                                                    ? "Drift detected"
                                                    : "Stable"}
                                            </span>

                                        </td>


                                        <td className="px-5 py-4">

                                            <button
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    void handleDeleteReport(report.id);
                                                }}
                                                disabled={deletingReportId === report.id}
                                                className="rounded-md border border-red-400/20 px-3 py-2 text-xs font-medium text-red-300 transition hover:bg-red-400/10 disabled:opacity-40"
                                            >
                                                {deletingReportId === report.id
                                                    ? "Deleting..."
                                                    : "Delete"}
                                            </button>

                                        </td>

                                    </tr>

                                ))}

                            </tbody>

                        </table>

                    </div>

                )}

            </div>


            {/* FOOTNOTE */}

            <p className="text-xs leading-6 text-slate-600">
                Drift analysis measures changes in feature and prediction
                distributions. It does not measure model accuracy or
                performance degradation without ground-truth labels.
            </p>

        </section>

    );

}


export default MonitoringWorkspace;