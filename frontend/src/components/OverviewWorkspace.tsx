import { useEffect, useState } from "react";

import type { Dataset } from "../services/datasets";
import type { PreprocessingRun } from "../services/preprocessing";
import type { TrainingRun } from "../services/training";
import type { RegisteredModel } from "../services/registry";
import type { Deployment } from "../services/deployments";

import { listPreprocessingRuns } from "../services/preprocessing";
import { listTrainingRuns } from "../services/training";
import { listRegisteredModels } from "../services/registry";
import { listDeployments } from "../services/deployments";

import type { WorkspaceView } from "./WorkspaceNavigation";

interface Props {
    datasets: Dataset[];
    datasetTotal: number;
    active: boolean;
    onNavigate: (view: WorkspaceView) => void;
}

interface ActivityItem {
    id: string;
    title: string;
    detail: string;
    date: string;
    status: string;
    destination: WorkspaceView;
}

function formatDate(value: string): string {
    if (!value) return "—";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "—";

    return date.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
    });
}

function getStatusStyle(status: string): string {
    const value = status.toLowerCase();

    if (
        value === "completed" ||
        value === "running" ||
        value === "uploaded"
    ) {
        return "border-emerald-400/15 bg-emerald-400/[0.06] text-emerald-300";
    }

    if (
        value === "failed" ||
        value === "error"
    ) {
        return "border-red-400/15 bg-red-400/[0.06] text-red-300";
    }

    if (
        value === "queued" ||
        value === "starting" ||
        value === "configured"
    ) {
        return "border-amber-400/15 bg-amber-400/[0.06] text-amber-300";
    }

    return "border-white/10 bg-white/[0.04] text-slate-400";
}

function MetricCard({
    label,
    value,
    description,
    code,
}: {
    label: string;
    value: string | number;
    description: string;
    code: string;
}) {
    return (
        <div className="rounded-2xl border border-white/[0.07] bg-[#0d1420] p-5 transition hover:border-white/[0.13]">
            <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-400">
                    {label}
                </p>

                <span className="grid size-8 place-items-center rounded-lg bg-white/[0.04] text-[10px] font-bold text-slate-500">
                    {code}
                </span>
            </div>

            <p className="mt-4 text-3xl font-bold tracking-tight text-white tabular-nums">
                {value.toLocaleString()}
            </p>

            <p className="mt-1 text-xs text-slate-600">
                {description}
            </p>
        </div>
    );
}

function WorkflowStep({
    number,
    title,
    description,
    complete,
    actionLabel,
    onClick,
}: {
    number: string;
    title: string;
    description: string;
    complete: boolean;
    actionLabel: string;
    onClick: () => void;
}) {
    return (
        <div className="flex items-center gap-4 rounded-xl border border-white/[0.06] bg-white/[0.015] p-4 transition hover:border-white/[0.12]">
            <div
                className={[
                    "grid size-10 shrink-0 place-items-center rounded-xl border text-sm font-bold",
                    complete
                        ? "border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-300"
                        : "border-white/10 bg-white/[0.03] text-slate-500",
                ].join(" ")}
            >
                {complete ? "✓" : number}
            </div>

            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-semibold text-slate-200">
                        {title}
                    </h4>

                    {complete && (
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                            Available
                        </span>
                    )}
                </div>

                <p className="mt-1 text-xs leading-5 text-slate-500">
                    {description}
                </p>
            </div>

            <button
                type="button"
                onClick={onClick}
                className="shrink-0 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:border-indigo-400/30 hover:bg-indigo-500/10 hover:text-indigo-200"
            >
                {actionLabel}
            </button>
        </div>
    );
}

export default function OverviewWorkspace({
    datasets,
    datasetTotal,
    active,
    onNavigate,
}: Props) {
    const [preprocessingRuns, setPreprocessingRuns] =
        useState<PreprocessingRun[]>([]);

    const [preprocessingTotal, setPreprocessingTotal] =
        useState(0);

    const [trainingRuns, setTrainingRuns] =
        useState<TrainingRun[]>([]);

    const [trainingTotal, setTrainingTotal] =
        useState(0);

    const [registeredModels, setRegisteredModels] =
        useState<RegisteredModel[]>([]);

    const [deployments, setDeployments] =
        useState<Deployment[]>([]);

    const [deploymentTotal, setDeploymentTotal] =
        useState(0);

    const [loading, setLoading] = useState(true);

    const [warning, setWarning] = useState<string | null>(null);

    useEffect(() => {
        if (!active) return;

        let cancelled = false;

        async function loadOverview() {
            setLoading(true);
            setWarning(null);

            const results = await Promise.allSettled([
                listPreprocessingRuns(0, 100),
                listTrainingRuns(0, 100),
                listRegisteredModels(),
                listDeployments({ offset: 0, limit: 100 }),
            ]);

            if (cancelled) return;

            const errors: string[] = [];

            const preprocessingResult = results[0];
            const trainingResult = results[1];
            const registryResult = results[2];
            const deploymentResult = results[3];

            if (preprocessingResult.status === "fulfilled") {
                setPreprocessingRuns(preprocessingResult.value.items);
                setPreprocessingTotal(preprocessingResult.value.total);
            } else {
                errors.push("Preprocessing data could not be loaded.");
            }

            if (trainingResult.status === "fulfilled") {
                setTrainingRuns(trainingResult.value.items);
                setTrainingTotal(trainingResult.value.total);
            } else {
                errors.push("Training data could not be loaded.");
            }

            if (registryResult.status === "fulfilled") {
                setRegisteredModels(registryResult.value.items);
            } else {
                errors.push("Registry data could not be loaded.");
            }

            if (deploymentResult.status === "fulfilled") {
                setDeployments(deploymentResult.value.items);
                setDeploymentTotal(deploymentResult.value.total);
            } else {
                errors.push("Deployment data could not be loaded.");
            }

            setWarning(
                errors.length > 0
                    ? errors.join(" ")
                    : null,
            );

            setLoading(false);
        }

        void loadOverview();

        return () => {
            cancelled = true;
        };
    }, [active]);

    const completedTraining = trainingRuns.filter(
        (run) => run.status === "completed",
    ).length;

    const runningTraining = trainingRuns.filter(
        (run) => run.status === "running" || run.status === "queued",
    ).length;

    const registeredVersionCount = registeredModels.reduce(
        (total, model) => total + model.versions.length,
        0,
    );

    const runningDeploymentCount = deployments.filter(
        (deployment) => deployment.status === "running",
    ).length;

    const failedDeploymentCount = deployments.filter(
        (deployment) => deployment.status === "failed",
    ).length;

    const activity: ActivityItem[] = [
        ...datasets.map((dataset) => ({
            id: `dataset-${dataset.id}`,
            title: "Dataset uploaded",
            detail: dataset.filename,
            date: dataset.created_at,
            status: "uploaded",
            destination: "datasets" as const,
        })),

        ...preprocessingRuns.map((run) => ({
            id: `preprocessing-${run.id}`,
            title: "Preprocessing completed",
            detail: `${run.task_type} · ${run.rows_after.toLocaleString()} rows`,
            date: run.created_at,
            status: "completed",
            destination: "lineage" as const,
        })),

        ...trainingRuns.map((run) => ({
            id: `training-${run.id}`,
            title: "Training run",
            detail: run.best_model_name ?? "Model training",
            date: run.created_at,
            status: run.status,
            destination: "training" as const,
        })),

        ...deployments.map((deployment) => ({
            id: `deployment-${deployment.id}`,
            title: "Deployment updated",
            detail: deployment.name,
            date: deployment.updated_at,
            status: deployment.status,
            destination: "deployments" as const,
        })),
    ];

    activity.sort(
        (a, b) =>
            new Date(b.date).getTime() -
            new Date(a.date).getTime(),
    );

    const recentActivity = activity.slice(0, 6);

    return (
        <div className="space-y-7">
            {/* Introduction */}
            <section className="relative overflow-hidden rounded-3xl border border-indigo-400/15 bg-[#111a2b] p-7 sm:p-9">
                <div className="pointer-events-none absolute -right-16 -top-28 size-80 rounded-full bg-indigo-500/[0.12] blur-3xl" />
                <div className="pointer-events-none absolute -bottom-32 left-1/3 size-72 rounded-full bg-violet-500/[0.08] blur-3xl" />

                <div className="relative max-w-3xl">
                    <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-300">
                        Your machine learning workspace
                    </p>

                    <h2 className="mt-4 text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl">
                        From raw data to
                        <span className="text-indigo-300">
                            {" "}production models.
                        </span>
                    </h2>

                    <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-400 sm:text-base">
                        Prepare datasets, run experiments, register model
                        versions, deploy models and monitor their behaviour
                        from one connected workspace.
                    </p>

                    <div className="mt-7 flex flex-wrap gap-3">
                        <button
                            type="button"
                            onClick={() => onNavigate("datasets")}
                            className="rounded-xl bg-indigo-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-indigo-400"
                        >
                            Open datasets
                        </button>

                        <button
                            type="button"
                            onClick={() => onNavigate("lineage")}
                            className="rounded-xl border border-white/10 bg-white/[0.03] px-5 py-3 text-sm font-semibold text-slate-300 transition hover:bg-white/[0.07]"
                        >
                            Explore lineage
                        </button>
                    </div>
                </div>
            </section>

            {/* Partial data warning */}
            {warning && (
                <div className="rounded-xl border border-amber-400/15 bg-amber-400/[0.04] p-4 text-sm text-amber-200">
                    {warning} Some dashboard figures may be incomplete.
                </div>
            )}

            {/* Metrics */}
            <section>
                <div className="mb-4 flex items-center justify-between">
                    <div>
                        <h3 className="text-lg font-semibold text-white">
                            Workspace summary
                        </h3>
                        <p className="mt-1 text-xs text-slate-500">
                            Current records from your local runtime.
                        </p>
                    </div>

                    {loading && (
                        <span className="text-xs text-slate-500">
                            Updating...
                        </span>
                    )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                    <MetricCard
                        label="Datasets"
                        value={datasetTotal}
                        description="Stored source files"
                        code="DS"
                    />

                    <MetricCard
                        label="Preprocessing"
                        value={preprocessingTotal}
                        description="Recorded preparation runs"
                        code="PR"
                    />

                    <MetricCard
                        label="Training runs"
                        value={trainingTotal}
                        description={`${completedTraining} completed · ${runningTraining} active`}
                        code="TR"
                    />

                    <MetricCard
                        label="Model versions"
                        value={registeredVersionCount}
                        description={`${registeredModels.length} registered models`}
                        code="RG"
                    />

                    <MetricCard
                        label="Active deployments"
                        value={runningDeploymentCount}
                        description={`${deploymentTotal} total · ${failedDeploymentCount} failed`}
                        code="DP"
                    />
                </div>
            </section>

            {/* Main dashboard panels */}
            <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
                {/* Guided workflow */}
                <section className="rounded-2xl border border-white/[0.07] bg-[#0d1420] p-5 sm:p-6">
                    <div className="mb-5">
                        <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-300">
                            Getting started
                        </p>

                        <h3 className="mt-2 text-lg font-semibold text-white">
                            Your ML workflow
                        </h3>

                        <p className="mt-1 text-sm text-slate-500">
                            Move through the lifecycle from data ingestion
                            to production.
                        </p>
                    </div>

                    <div className="space-y-3">
                        <WorkflowStep
                            number="01"
                            title="Add a dataset"
                            description="Upload a CSV file and inspect its structure."
                            complete={datasetTotal > 0}
                            actionLabel="Open data"
                            onClick={() => onNavigate("datasets")}
                        />

                        <WorkflowStep
                            number="02"
                            title="Prepare the data"
                            description="Configure preprocessing and create train/test splits."
                            complete={preprocessingTotal > 0}
                            actionLabel="Prepare"
                            onClick={() => onNavigate("datasets")}
                        />

                        <WorkflowStep
                            number="03"
                            title="Train models"
                            description="Run experiments and compare candidate models."
                            complete={completedTraining > 0}
                            actionLabel="Train"
                            onClick={() => onNavigate("training")}
                        />

                        <WorkflowStep
                            number="04"
                            title="Register a model"
                            description="Promote a trained model into the model registry."
                            complete={registeredVersionCount > 0}
                            actionLabel="Registry"
                            onClick={() => onNavigate("registry")}
                        />

                        <WorkflowStep
                            number="05"
                            title="Deploy and monitor"
                            description="Create a serving deployment and track model behaviour."
                            complete={deploymentTotal > 0}
                            actionLabel="Deploy"
                            onClick={() => onNavigate("deployments")}
                        />
                    </div>
                </section>

                {/* Recent activity */}
                <section className="rounded-2xl border border-white/[0.07] bg-[#0d1420] p-5 sm:p-6">
                    <div className="flex items-center justify-between">
                        <div>
                            <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-300">
                                Workspace activity
                            </p>

                            <h3 className="mt-2 text-lg font-semibold text-white">
                                Recent activity
                            </h3>
                        </div>

                        <span className="text-xs text-slate-600">
                            Latest records
                        </span>
                    </div>

                    <div className="mt-5 space-y-1">
                        {recentActivity.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-white/10 p-8 text-center">
                                <p className="text-sm font-medium text-slate-300">
                                    Nothing here yet
                                </p>

                                <p className="mt-2 text-xs leading-5 text-slate-500">
                                    Upload a dataset to start building
                                    your ML workflow.
                                </p>

                                <button
                                    type="button"
                                    onClick={() => onNavigate("datasets")}
                                    className="mt-4 text-xs font-semibold text-indigo-300 hover:text-indigo-200"
                                >
                                    Go to datasets
                                </button>
                            </div>
                        ) : (
                            recentActivity.map((item) => (
                                <button
                                    type="button"
                                    key={item.id}
                                    onClick={() => onNavigate(item.destination)}
                                    className="flex w-full items-start gap-3 rounded-xl p-3 text-left transition hover:bg-white/[0.035]"
                                >
                                    <span className="mt-1.5 size-2 shrink-0 rounded-full bg-indigo-400" />

                                    <span className="min-w-0 flex-1">
                                        <span className="flex flex-wrap items-center gap-2">
                                            <span className="text-sm font-medium text-slate-200">
                                                {item.title}
                                            </span>

                                            <span
                                                className={[
                                                    "rounded-md border px-2 py-0.5 text-[10px] font-semibold capitalize",
                                                    getStatusStyle(item.status),
                                                ].join(" ")}
                                            >
                                                {item.status}
                                            </span>
                                        </span>

                                        <span className="mt-1 block truncate text-xs text-slate-500">
                                            {item.detail}
                                        </span>

                                        <span className="mt-1.5 block text-[10px] text-slate-600">
                                            {formatDate(item.date)}
                                        </span>
                                    </span>
                                </button>
                            ))
                        )}
                    </div>

                    <div className="mt-4 border-t border-white/[0.06] pt-4">
                        <div className="flex items-center justify-between gap-3">
                            <div>
                                <p className="text-xs font-semibold text-slate-300">
                                    Deployment health
                                </p>

                                <p className="mt-1 text-[11px] text-slate-600">
                                    Based on deployment status records
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={() => onNavigate("deployments")}
                                className="text-xs font-semibold text-indigo-300 hover:text-indigo-200"
                            >
                                View deployments
                            </button>
                        </div>

                        <div className="mt-3 flex flex-wrap gap-2">
                            <span className="rounded-lg border border-emerald-400/15 bg-emerald-400/[0.05] px-3 py-2 text-xs text-emerald-300">
                                {runningDeploymentCount} running
                            </span>

                            <span className="rounded-lg border border-red-400/15 bg-red-400/[0.05] px-3 py-2 text-xs text-red-300">
                                {failedDeploymentCount} failed
                            </span>

                            <span className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-slate-400">
                                {Math.max(0, deploymentTotal - runningDeploymentCount - failedDeploymentCount)} other
                            </span>
                        </div>
                    </div>
                </section>
            </div>

            {/* Dataset snapshot */}
            <section className="rounded-2xl border border-white/[0.07] bg-[#0d1420] p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-300">
                            Data workspace
                        </p>

                        <h3 className="mt-2 text-lg font-semibold text-white">
                            Recently added datasets
                        </h3>
                    </div>

                    <button
                        type="button"
                        onClick={() => onNavigate("datasets")}
                        className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.05]"
                    >
                        View all datasets
                    </button>
                </div>

                {datasets.length === 0 ? (
                    <p className="mt-5 text-sm text-slate-500">
                        No datasets have been uploaded yet.
                    </p>
                ) : (
                    <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {datasets.slice(0, 3).map((dataset) => (
                            <button
                                type="button"
                                key={dataset.id}
                                onClick={() => onNavigate("datasets")}
                                className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 text-left transition hover:border-indigo-400/20 hover:bg-indigo-500/[0.03]"
                            >
                                <div className="flex items-center justify-between gap-3">
                                    <span className="rounded-md bg-emerald-400/[0.08] px-2 py-1 text-[10px] font-bold text-emerald-300">
                                        CSV
                                    </span>

                                    <span className="text-[10px] text-slate-600">
                                        {formatDate(dataset.created_at)}
                                    </span>
                                </div>

                                <p className="mt-3 truncate text-sm font-semibold text-slate-200">
                                    {dataset.filename}
                                </p>

                                <p className="mt-2 text-xs text-slate-500">
                                    {dataset.row_count.toLocaleString()} rows
                                    {" · "}
                                    {dataset.columns.length} columns
                                </p>
                            </button>
                        ))}
                    </div>
                )}
            </section>
        </div>
    );
}