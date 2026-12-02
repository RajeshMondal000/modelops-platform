import { useEffect, useMemo, useState } from "react";

import type { Dataset } from "../services/datasets";
import type { PreprocessingRun } from "../services/preprocessing";
import type { TrainingRun } from "../services/training";
import type { RegisteredModel, ModelVersion } from "../services/registry";
import type { Deployment } from "../services/deployments";

import { listPreprocessingRuns } from "../services/preprocessing";
import { listTrainingRuns } from "../services/training";
import { listRegisteredModels } from "../services/registry";
import { listDeployments } from "../services/deployments";

import type { WorkspaceView } from "./WorkspaceNavigation";
import WorkspaceSectionCard from "./WorkspaceSectionCard";

interface Props {
    datasets: Dataset[];
    active: boolean;
    onNavigate: (view: WorkspaceView) => void;
}

interface RegisteredVersionItem {
    modelName: string;
    version: ModelVersion;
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

function StatusPill({ status }: { status: string }) {
    const value = status.toLowerCase();

    let style = "border-white/10 bg-white/[0.04] text-slate-400";

    if (
        value === "completed" ||
        value === "ready" ||
        value === "running"
    ) {
        style = "border-emerald-400/15 bg-emerald-400/[0.06] text-emerald-300";
    } else if (
        value === "failed"
    ) {
        style = "border-red-400/15 bg-red-400/[0.06] text-red-300";
    } else if (
        value === "queued" ||
        value === "starting" ||
        value === "configured"
    ) {
        style = "border-amber-400/15 bg-amber-400/[0.06] text-amber-300";
    }

    return (
        <span className={`rounded-md border px-2 py-1 text-[10px] font-semibold capitalize ${style}`}>
            {status}
        </span>
    );
}

function LineageNode({
    number,
    title,
    subtitle,
    children,
}: {
    number: string;
    title: string;
    subtitle: string;
    children: React.ReactNode;
}) {
    return (
        <div className="relative rounded-2xl border border-white/[0.07] bg-[#0d1420] p-5 sm:p-6">
            <div className="flex flex-wrap items-start gap-4">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-indigo-400/20 bg-indigo-500/[0.08] text-xs font-bold text-indigo-300">
                    {number}
                </div>

                <div className="min-w-0 flex-1">
                    <h3 className="text-base font-semibold text-white">
                        {title}
                    </h3>

                    <p className="mt-1 text-xs leading-5 text-slate-500">
                        {subtitle}
                    </p>
                </div>
            </div>

            <div className="mt-5">
                {children}
            </div>
        </div>
    );
}

function LineageConnector() {
    return (
        <div className="flex h-9 items-center pl-8">
            <div className="h-full border-l border-dashed border-indigo-400/30" />
            <span className="ml-3 text-xs text-indigo-300">↓</span>
        </div>
    );
}

function IdValue({
    label,
    value,
}: {
    label: string;
    value: string;
}) {
    return (
        <div className="min-w-0 rounded-lg border border-white/[0.06] bg-black/10 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                {label}
            </p>

            <p
                title={value}
                className="mt-1 truncate font-mono text-[11px] text-slate-400"
            >
                {value || "—"}
            </p>
        </div>
    );
}

export default function DatasetLineageWorkspace({
    datasets,
    active,
    onNavigate,
}: Props) {
    const [selectedDatasetId, setSelectedDatasetId] =
        useState("");

    const [preprocessingRuns, setPreprocessingRuns] =
        useState<PreprocessingRun[]>([]);

    const [trainingRuns, setTrainingRuns] =
        useState<TrainingRun[]>([]);

    const [registeredModels, setRegisteredModels] =
        useState<RegisteredModel[]>([]);

    const [deployments, setDeployments] =
        useState<Deployment[]>([]);

    const [loading, setLoading] = useState(false);

    const [error, setError] = useState<string | null>(null);

    const [lastUpdated, setLastUpdated] = useState<string | null>(null);

    const selectedDataset = useMemo(
        () =>
            datasets.find(
                (dataset) => dataset.id === selectedDatasetId,
            ) ?? datasets[0] ?? null,
        [datasets, selectedDatasetId],
    );

    useEffect(() => {
        if (!active) return;

        let cancelled = false;

        async function loadLineageData() {
            setLoading(true);
            setError(null);

            try {
                const [
                    preprocessingResult,
                    trainingResult,
                    registryResult,
                    deploymentResult,
                ] = await Promise.all([
                    listPreprocessingRuns(0, 100),
                    listTrainingRuns(0, 100),
                    listRegisteredModels(),
                    listDeployments({ offset: 0, limit: 100 }),
                ]);

                if (cancelled) return;

                setPreprocessingRuns(preprocessingResult.items);
                setTrainingRuns(trainingResult.items);
                setRegisteredModels(registryResult.items);
                setDeployments(deploymentResult.items);
                setLastUpdated(new Date().toISOString());
            } catch (err) {
                if (!cancelled) {
                    setError(
                        err instanceof Error
                            ? err.message
                            : "Could not load dataset lineage.",
                    );
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        }

        void loadLineageData();

        return () => {
            cancelled = true;
        };
    }, [active]);

    const relatedPreprocessingRuns = preprocessingRuns.filter(
        (run) => run.source_dataset_id === selectedDataset?.id,
    );

    const preprocessingIds = new Set(
        relatedPreprocessingRuns.map((run) => run.id),
    );

    const relatedTrainingRuns = trainingRuns.filter(
        (run) => preprocessingIds.has(run.preprocessing_run_id),
    );

    const mlflowRunIds = new Set(
        relatedTrainingRuns
            .map(
                (run) =>
                    run.mlflow_run_id ??
                    run.results?.mlflow_run_id ??
                    null,
            )
            .filter((value): value is string => Boolean(value)),
    );

    const modelUris = new Set(
        relatedTrainingRuns
            .map((run) => run.model_uri)
            .filter((value): value is string => Boolean(value)),
    );

    const relatedVersions: RegisteredVersionItem[] =
        registeredModels.flatMap((model) =>
            model.versions
                .filter(
                    (version) =>
                        Boolean(version.run_id) &&
                        mlflowRunIds.has(version.run_id),
                )
                .map((version) => ({
                    modelName: model.name,
                    version,
                })),
        );

    const relatedDeployments = deployments.filter(
        (deployment) =>
            (
                deployment.mlflow_run_id !== null &&
                mlflowRunIds.has(deployment.mlflow_run_id)
            ) ||
            modelUris.has(deployment.model_uri),
    );

    if (!selectedDataset) {
        return (
            <div className="space-y-6">

                <WorkspaceSectionCard
                    eyebrow="DATA PROVENANCE"
                    title="Dataset lineage explorer"
                    description="Trace source datasets through preprocessing, model experiments, model registration and deployment."
                    imageSrc="/images/modelops-lineage.webp"
                    imageAlt="Dataset lineage connecting preprocessing, training, models and deployments"
                />

                <section className="rounded-2xl border border-white/[0.07] bg-[#0d1420] p-8 text-center sm:p-12">
                    <h3 className="text-xl font-semibold text-white">
                        No dataset available
                    </h3>

                    <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
                        Upload a dataset before exploring its preprocessing,
                        training and deployment lineage.
                    </p>

                    <button
                        type="button"
                        onClick={() => onNavigate("datasets")}
                        className="mt-6 rounded-xl bg-indigo-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-indigo-400"
                    >
                        Open datasets
                    </button>
                </section>

            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Dataset selection */}
            <WorkspaceSectionCard
                eyebrow="DATA PROVENANCE"
                title="Dataset lineage explorer"
                description="Follow the recorded relationships from an uploaded source dataset through preprocessing runs, generated train/test splits, training experiments, registered model versions and serving deployments."
                imageSrc="/images/modelops-lineage.webp"
                imageAlt="Dataset lineage graph showing the machine learning workflow"
            />
            <section className="rounded-2xl border border-white/[0.07] bg-[#0d1420] p-5 sm:p-6">
                <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
                    <div>
                        <p className="text-xs font-bold uppercase tracking-[0.16em] text-indigo-300">
                            Provenance explorer
                        </p>

                        <h2 className="mt-2 text-xl font-semibold text-white">
                            Trace a dataset through the ML lifecycle
                        </h2>

                        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
                            Select a source dataset to inspect its recorded
                            preprocessing runs, generated splits, training
                            runs, registered model versions and deployments.
                        </p>
                    </div>

                    <div className="w-full lg:max-w-sm">
                        <label
                            htmlFor="lineage-dataset"
                            className="mb-2 block text-xs font-medium text-slate-400"
                        >
                            Source dataset
                        </label>

                        <select
                            id="lineage-dataset"
                            value={selectedDataset.id}
                            onChange={(event) =>
                                setSelectedDatasetId(event.target.value)
                            }
                            className="w-full rounded-xl border border-white/10 bg-[#080d16] px-4 py-3 text-sm text-slate-200 outline-none focus:border-indigo-400/40"
                        >
                            {datasets.map((dataset) => (
                                <option
                                    key={dataset.id}
                                    value={dataset.id}
                                >
                                    {dataset.filename}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {error && (
                    <div className="mt-5 rounded-xl border border-red-400/15 bg-red-400/[0.04] p-4 text-sm text-red-300">
                        {error}
                    </div>
                )}

                <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <IdValue
                        label="Dataset ID"
                        value={selectedDataset.id}
                    />

                    <IdValue
                        label="Rows"
                        value={selectedDataset.row_count.toLocaleString()}
                    />

                    <IdValue
                        label="Columns"
                        value={String(selectedDataset.columns.length)}
                    />

                    <IdValue
                        label="Format"
                        value={selectedDataset.file_format.toUpperCase()}
                    />
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-slate-600">
                        {lastUpdated
                            ? `Lineage refreshed ${formatDate(lastUpdated)}`
                            : "Lineage has not been refreshed yet."}
                    </p>

                    {loading && (
                        <span className="text-xs text-indigo-300">
                            Loading lineage records...
                        </span>
                    )}
                </div>
            </section>

            {/* Pipeline */}
            <section>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h3 className="text-lg font-semibold text-white">
                            Lineage graph
                        </h3>

                        <p className="mt-1 text-xs text-slate-500">
                            Recorded relationships for this source dataset.
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={() => onNavigate("training")}
                        className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.05]"
                    >
                        Open training workspace
                    </button>
                </div>

                <div className="space-y-0">
                    {/* Stage 1: Source dataset */}
                    <LineageNode
                        number="01"
                        title="Source dataset"
                        subtitle="Original uploaded data"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <p className="text-sm font-semibold text-slate-200">
                                    {selectedDataset.filename}
                                </p>

                                <p className="mt-1 text-xs text-slate-500">
                                    {selectedDataset.row_count.toLocaleString()} rows
                                    {" · "}
                                    {selectedDataset.columns.length} columns
                                </p>
                            </div>

                            <StatusPill status="uploaded" />
                        </div>

                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                            <IdValue
                                label="Created"
                                value={formatDate(selectedDataset.created_at)}
                            />

                            <IdValue
                                label="SHA-256"
                                value={selectedDataset.sha256}
                            />
                        </div>
                    </LineageNode>

                    <LineageConnector />

                    {/* Stage 2: Preprocessing */}
                    <LineageNode
                        number="02"
                        title="Preprocessing runs"
                        subtitle="Source dataset → prepared train/test datasets"
                    >
                        {relatedPreprocessingRuns.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-white/10 p-5 text-sm text-slate-500">
                                No preprocessing runs are linked to this
                                dataset yet. Open the dataset workspace and
                                use Prepare to create the first run.
                            </p>
                        ) : (
                            <div className="space-y-4">
                                {relatedPreprocessingRuns.map((run) => (
                                    <div
                                        key={run.id}
                                        className="rounded-xl border border-white/[0.07] bg-black/10 p-4"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div>
                                                <p className="text-sm font-semibold text-slate-200">
                                                    {run.task_type} preprocessing
                                                </p>

                                                <p className="mt-1 text-xs text-slate-500">
                                                    {formatDate(run.created_at)}
                                                </p>
                                            </div>

                                            <StatusPill status="completed" />
                                        </div>

                                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                                            <IdValue
                                                label="Preprocessing run ID"
                                                value={run.id}
                                            />

                                            <IdValue
                                                label="Target column"
                                                value={run.target_column}
                                            />
                                        </div>

                                        <div className="mt-4 grid gap-3 sm:grid-cols-3">
                                            <div className="rounded-lg bg-white/[0.025] p-3">
                                                <p className="text-[10px] uppercase tracking-wider text-slate-600">
                                                    Rows before
                                                </p>

                                                <p className="mt-1 text-lg font-semibold text-slate-200">
                                                    {run.rows_before.toLocaleString()}
                                                </p>
                                            </div>

                                            <div className="rounded-lg bg-white/[0.025] p-3">
                                                <p className="text-[10px] uppercase tracking-wider text-slate-600">
                                                    Rows after
                                                </p>

                                                <p className="mt-1 text-lg font-semibold text-slate-200">
                                                    {run.rows_after.toLocaleString()}
                                                </p>
                                            </div>

                                            <div className="rounded-lg bg-white/[0.025] p-3">
                                                <p className="text-[10px] uppercase tracking-wider text-slate-600">
                                                    Features
                                                </p>

                                                <p className="mt-1 text-lg font-semibold text-slate-200">
                                                    {run.feature_columns.length}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                                            <IdValue
                                                label="Train dataset ID"
                                                value={run.train_dataset_id}
                                            />

                                            <IdValue
                                                label="Test dataset ID"
                                                value={run.test_dataset_id}
                                            />
                                        </div>

                                        <div className="mt-4 flex flex-wrap gap-2">
                                            <span className="rounded-lg border border-indigo-400/15 bg-indigo-400/[0.05] px-3 py-2 text-xs text-indigo-200">
                                                Train: {run.train_rows.toLocaleString()} rows
                                            </span>

                                            <span className="rounded-lg border border-violet-400/15 bg-violet-400/[0.05] px-3 py-2 text-xs text-violet-200">
                                                Test: {run.test_rows.toLocaleString()} rows
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </LineageNode>

                    <LineageConnector />

                    {/* Stage 3: Training */}
                    <LineageNode
                        number="03"
                        title="Training runs"
                        subtitle="Preprocessing run → model experiments"
                    >
                        {relatedTrainingRuns.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-white/10 p-5 text-sm text-slate-500">
                                No training runs are linked to these
                                preprocessing runs yet.
                            </p>
                        ) : (
                            <div className="space-y-3">
                                {relatedTrainingRuns.map((run) => (
                                    <div
                                        key={run.id}
                                        className="rounded-xl border border-white/[0.07] bg-black/10 p-4"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div>
                                                <p className="text-sm font-semibold text-slate-200">
                                                    {run.best_model_name ??
                                                        "Training experiment"}
                                                </p>

                                                <p className="mt-1 text-xs text-slate-500">
                                                    {formatDate(run.created_at)}
                                                </p>
                                            </div>

                                            <StatusPill status={run.status} />
                                        </div>

                                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                                            <IdValue
                                                label="Training run ID"
                                                value={run.id}
                                            />

                                            <IdValue
                                                label="MLflow run ID"
                                                value={
                                                    run.mlflow_run_id ??
                                                    run.results?.mlflow_run_id ??
                                                    "Not assigned"
                                                }
                                            />
                                        </div>

                                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                            <IdValue
                                                label="Model URI"
                                                value={run.model_uri ?? "Not available"}
                                            />

                                            <IdValue
                                                label="Preprocessing run ID"
                                                value={run.preprocessing_run_id}
                                            />
                                        </div>

                                        {run.error_message && (
                                            <p className="mt-3 rounded-lg border border-red-400/10 bg-red-400/[0.04] p-3 text-xs text-red-300">
                                                {run.error_message}
                                            </p>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </LineageNode>

                    <LineageConnector />

                    {/* Stage 4: Registry */}
                    <LineageNode
                        number="04"
                        title="Registered model versions"
                        subtitle="MLflow run ID → model registry version"
                    >
                        {relatedVersions.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-white/10 p-5 text-sm text-slate-500">
                                No registered model versions could be
                                matched to the MLflow run IDs associated
                                with this dataset.
                            </p>
                        ) : (
                            <div className="grid gap-3 md:grid-cols-2">
                                {relatedVersions.map((item) => (
                                    <div
                                        key={`${item.modelName}-${item.version.version}`}
                                        className="rounded-xl border border-white/[0.07] bg-black/10 p-4"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div>
                                                <p className="text-sm font-semibold text-slate-200">
                                                    {item.modelName}
                                                </p>

                                                <p className="mt-1 text-xs text-slate-500">
                                                    Version {item.version.version}
                                                </p>
                                            </div>

                                            <StatusPill status={item.version.status} />
                                        </div>

                                        <div className="mt-4 space-y-3">
                                            <IdValue
                                                label="MLflow run ID"
                                                value={item.version.run_id}
                                            />

                                            <IdValue
                                                label="Model source"
                                                value={item.version.source}
                                            />
                                        </div>

                                        {item.version.aliases.length > 0 && (
                                            <div className="mt-3 flex flex-wrap gap-2">
                                                {item.version.aliases.map((alias) => (
                                                    <span
                                                        key={alias}
                                                        className="rounded-md border border-indigo-400/15 bg-indigo-400/[0.05] px-2 py-1 text-[10px] text-indigo-200"
                                                    >
                                                        {alias}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </LineageNode>

                    <LineageConnector />

                    {/* Stage 5: Deployments */}
                    <LineageNode
                        number="05"
                        title="Deployments"
                        subtitle="Registered model → serving deployment"
                    >
                        {relatedDeployments.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-white/10 p-5 text-sm text-slate-500">
                                No deployments could be matched to the
                                training run IDs or model URIs in this
                                lineage.
                            </p>
                        ) : (
                            <div className="grid gap-3 md:grid-cols-2">
                                {relatedDeployments.map((deployment) => (
                                    <div
                                        key={deployment.id}
                                        className="rounded-xl border border-white/[0.07] bg-black/10 p-4"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div>
                                                <p className="text-sm font-semibold text-slate-200">
                                                    {deployment.name}
                                                </p>

                                                <p className="mt-1 text-xs text-slate-500">
                                                    {deployment.model_name}
                                                    {" · "}
                                                    Version {deployment.model_version}
                                                </p>
                                            </div>

                                            <StatusPill status={deployment.status} />
                                        </div>

                                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                                            <IdValue
                                                label="Environment"
                                                value={deployment.environment}
                                            />

                                            <IdValue
                                                label="Resource profile"
                                                value={deployment.resource_profile}
                                            />
                                        </div>

                                        <div className="mt-3">
                                            <IdValue
                                                label="Deployment ID"
                                                value={deployment.id}
                                            />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </LineageNode>
                </div>
            </section>

            {/* Provenance note */}
            <section className="rounded-xl border border-white/[0.06] bg-white/[0.015] p-4">
                <p className="text-xs font-semibold text-slate-400">
                    Lineage coverage
                </p>

                <p className="mt-2 text-xs leading-6 text-slate-600">
                    This view reconstructs relationships from source dataset
                    IDs, preprocessing run IDs, training run IDs, MLflow run
                    IDs and deployment model references. It uses the records
                    returned by the current list APIs. Applying a saved
                    preprocessing pipeline to another dataset is not currently
                    persisted as a dataset parent-child relationship, so those
                    transformations are not represented here.
                </p>
            </section>
        </div>
    );
}