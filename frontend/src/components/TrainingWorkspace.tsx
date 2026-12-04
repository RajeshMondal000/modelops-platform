
import {
    useCallback,
    useEffect,
    useState,
} from "react";

import {
    listPreprocessingRuns,
    deletePreprocessingRun,
    type PreprocessingRun,
} from "../services/preprocessing";

import {
    createTrainingRun,
    listTrainingRuns,
    deleteTrainingRun,
    type ModelName,
    type SelectionMetric,
    type TrainingRequest,
    type TrainingRun,
    type CandidateResult,
} from "../services/training";

import TrainingAnalyticsCharts, {
    TrainingHistoryStatusChart,
} from "./TrainingAnalyticsCharts";

import WorkspaceSectionCard from "./WorkspaceSectionCard";

const CLASSIFICATION_MODELS: ModelName[] = [
    "logistic_regression",
    "decision_tree",
    "random_forest",
    "extra_trees",
];

const REGRESSION_MODELS: ModelName[] = [
    "linear_regression",
    "decision_tree",
    "random_forest",
    "extra_trees",
];


const CLASSIFICATION_METRICS: SelectionMetric[] = [
    "f1_weighted",
    "accuracy",
    "precision_weighted",
    "recall_weighted",
];

const REGRESSION_METRICS: SelectionMetric[] = [
    "rmse",
    "mae",
    "r2",
];


const MODEL_LABELS: Record<ModelName, string> = {
    logistic_regression: "Logistic Regression",
    linear_regression: "Linear Regression",
    decision_tree: "Decision Tree",
    random_forest: "Random Forest",
    extra_trees: "Extra Trees",
};


const METRIC_LABELS: Record<string, string> = {
    accuracy: "Accuracy",
    precision_weighted: "Weighted Precision",
    recall_weighted: "Weighted Recall",
    f1_weighted: "Weighted F1",
    mae: "MAE",
    rmse: "RMSE",
    r2: "R²",
};


function getErrorMessage(error: unknown): string {

    return error instanceof Error
        ? error.message
        : "An unexpected error occurred.";
}


function hasSavedPipeline(run: PreprocessingRun): boolean {

    const artifact = run.config?.preprocessor_artifact;

    if (
        typeof artifact !== "object" ||
        artifact === null
    ) {
        return false;
    }

    return (
        "storage_key" in artifact &&
        typeof artifact.storage_key === "string"
    );
}


function formatDate(value: string): string {

    return new Date(value).toLocaleString();
}


function formatModel(name: string): string {

    return MODEL_LABELS[name as ModelName] ?? name;
}


function formatMetric(
    metric: string,
    value: number,
): string {

    if (
        metric === "accuracy" ||
        metric === "precision_weighted" ||
        metric === "recall_weighted" ||
        metric === "f1_weighted"
    ) {
        return `${(value * 100).toFixed(2)}%`;
    }

    return value.toLocaleString(
        undefined,
        {
            maximumFractionDigits: 4,
        },
    );
}


function StatusBadge({ status }: { status: string }) {

    const styles: Record<string, string> = {
        queued: "border-amber-400/20 bg-amber-400/10 text-amber-300",
        running: "border-blue-400/20 bg-blue-400/10 text-blue-300",
        completed: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
        failed: "border-red-400/20 bg-red-400/10 text-red-300",
    };

    return (
        <span
            className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${styles[status] ??
                "border-white/10 bg-white/5 text-slate-400"
                }`}
        >
            {status.toUpperCase()}
        </span>
    );
}


function MetricCard({
    label,
    value,
}: {
    label: string;
    value: string;
}) {

    return (
        <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

            <p className="text-xs text-slate-500">
                {label}
            </p>

            <p className="mt-2 text-2xl font-bold tabular-nums text-slate-100">
                {value}
            </p>

        </div>
    );
}


function CandidateTable({
    candidates,
    selectedMetric,
    bestModel,
}: {
    candidates: CandidateResult[];
    selectedMetric: string;
    bestModel: string;
}) {

    return (

        <div className="overflow-x-auto rounded-lg border border-white/10">

            <table className="w-full min-w-[650px] text-left text-sm">

                <thead className="bg-white/[0.035] text-xs uppercase tracking-wider text-slate-500">

                    <tr>
                        <th className="px-5 py-4">Model</th>
                        <th className="px-5 py-4">Status</th>
                        <th className="px-5 py-4">CV Score</th>
                        <th className="px-5 py-4">MLflow Run</th>
                    </tr>

                </thead>

                <tbody className="divide-y divide-white/5">

                    {candidates.map((candidate) => {

                        const metric =
                            candidate.cv_metrics?.[selectedMetric];

                        const isBest =
                            candidate.model_name === bestModel;

                        return (

                            <tr
                                key={candidate.model_name}
                                className={
                                    isBest
                                        ? "bg-emerald-500/[0.045]"
                                        : "hover:bg-white/[0.02]"
                                }
                            >

                                <td className="px-5 py-4">

                                    <p className="font-medium text-slate-200">
                                        {formatModel(candidate.model_name)}
                                    </p>

                                    {isBest && (
                                        <p className="mt-1 text-xs font-medium text-emerald-400">
                                            Best candidate
                                        </p>
                                    )}

                                </td>

                                <td className="px-5 py-4">

                                    {candidate.status === "completed" ? (

                                        <span className="text-xs text-emerald-400">
                                            Completed
                                        </span>

                                    ) : (

                                        <span className="text-xs text-red-400">
                                            Failed
                                        </span>

                                    )}

                                </td>

                                <td className="px-5 py-4 tabular-nums text-slate-300">

                                    {metric ? (

                                        <span>
                                            {formatMetric(
                                                selectedMetric,
                                                metric.mean,
                                            )}

                                            <span className="ml-1 text-xs text-slate-500">
                                                ± {formatMetric(
                                                    selectedMetric,
                                                    metric.std,
                                                )}
                                            </span>
                                        </span>

                                    ) : (

                                        "—"

                                    )}

                                </td>

                                <td className="px-5 py-4">

                                    <span className="font-mono text-xs text-slate-500">
                                        {candidate.mlflow_run_id
                                            ? candidate.mlflow_run_id.slice(0, 12)
                                            : "—"}
                                    </span>

                                </td>

                            </tr>

                        );

                    })}

                </tbody>

            </table>

        </div>

    );
}


export default function TrainingWorkspace() {

    // -----------------------------------
    // PREPROCESSING RUNS
    // -----------------------------------

    const [preprocessingRuns, setPreprocessingRuns] =
        useState<PreprocessingRun[]>([]);

    const [selectedPreprocessingId, setSelectedPreprocessingId] =
        useState("");

    const [loadingPipelines, setLoadingPipelines] =
        useState(true);

    const [deletingPreprocessingId, setDeletingPreprocessingId] =
        useState<string | null>(null);

    const [pipelineError, setPipelineError] =
        useState<string | null>(null);


    // -----------------------------------
    // TRAINING CONFIGURATION
    // -----------------------------------

    const [selectedModels, setSelectedModels] =
        useState<ModelName[]>(CLASSIFICATION_MODELS);

    const [cvFolds, setCvFolds] = useState("3");

    const [randomState, setRandomState] = useState("42");

    const [selectionMetric, setSelectionMetric] =
        useState<SelectionMetric>("f1_weighted");

    const [submitting, setSubmitting] = useState(false);

    const [submitError, setSubmitError] =
        useState<string | null>(null);


    // -----------------------------------
    // TRAINING HISTORY
    // -----------------------------------

    const [trainingRuns, setTrainingRuns] =
        useState<TrainingRun[]>([]);

    const [totalTrainingRuns, setTotalTrainingRuns] =
        useState(0);

    const [selectedTrainingRunId, setSelectedTrainingRunId] =
        useState("");

    const [loadingHistory, setLoadingHistory] =
        useState(true);

    const [deletingTrainingId, setDeletingTrainingId] =
        useState<string | null>(null);


    const [historyError, setHistoryError] =
        useState<string | null>(null);


    // -----------------------------------
    // LOAD PREPROCESSING RUNS
    // -----------------------------------

    useEffect(() => {

        let active = true;

        async function loadPipelines() {

            setLoadingPipelines(true);
            setPipelineError(null);

            try {

                const response = await listPreprocessingRuns();

                if (!active) return;

                const usableRuns = response.items.filter(
                    hasSavedPipeline,
                );

                setPreprocessingRuns(usableRuns);

                const firstRun = usableRuns[0];

                if (firstRun) {

                    setSelectedPreprocessingId(firstRun.id);

                    if (firstRun.task_type === "regression") {

                        setSelectedModels(REGRESSION_MODELS);
                        setSelectionMetric("rmse");

                    } else {

                        setSelectedModels(CLASSIFICATION_MODELS);
                        setSelectionMetric("f1_weighted");

                    }
                }

            } catch (error) {

                if (active) {
                    setPipelineError(getErrorMessage(error));
                }

            } finally {

                if (active) {
                    setLoadingPipelines(false);
                }

            }
        }

        void loadPipelines();

        return () => {
            active = false;
        };

    }, []);


    // -----------------------------------
    // LOAD AND REFRESH TRAINING HISTORY
    // -----------------------------------

    const refreshTrainingRuns = useCallback(async () => {

        try {

            const response = await listTrainingRuns(0, 50);

            setTrainingRuns(response.items);
            setTotalTrainingRuns(response.total);
            setHistoryError(null);

        } catch (error) {

            setHistoryError(getErrorMessage(error));

        } finally {

            setLoadingHistory(false);

        }

    }, []);


    useEffect(() => {

        let active = true;

        async function loadInitialHistory() {

            try {

                const response = await listTrainingRuns(0, 50);

                if (!active) return;

                setTrainingRuns(response.items);
                setTotalTrainingRuns(response.total);
                setHistoryError(null);

            } catch (error) {

                if (active) {
                    setHistoryError(getErrorMessage(error));
                }

            } finally {

                if (active) {
                    setLoadingHistory(false);
                }

            }
        }

        void loadInitialHistory();

        return () => {
            active = false;
        };

    }, []);


    const hasActiveJobs = trainingRuns.some(
        (run) =>
            run.status === "queued" ||
            run.status === "running",
    );


    // Automatically refresh while jobs are active.
    useEffect(() => {

        if (!hasActiveJobs) return;

        const timer = window.setInterval(() => {
            void refreshTrainingRuns();
        }, 2500);

        return () => {
            window.clearInterval(timer);
        };

    }, [hasActiveJobs, refreshTrainingRuns]);


    // -----------------------------------
    // DERIVED CONFIGURATION
    // -----------------------------------

    const selectedPreprocessingRun =
        preprocessingRuns.find(
            (run) => run.id === selectedPreprocessingId,
        );

    const selectedTask =
        selectedPreprocessingRun?.task_type === "regression"
            ? "regression"
            : "classification";


    const availableModels =
        selectedTask === "classification"
            ? CLASSIFICATION_MODELS
            : REGRESSION_MODELS;

    const availableMetrics =
        selectedTask === "classification"
            ? CLASSIFICATION_METRICS
            : REGRESSION_METRICS;


    const selectedTrainingRun =
        trainingRuns.find(
            (run) => run.id === selectedTrainingRunId,
        ) ?? trainingRuns[0];


    function handlePreprocessingSelection(runId: string) {

        setSelectedPreprocessingId(runId);

        const selectedRun = preprocessingRuns.find(
            (run) => run.id === runId,
        );

        if (!selectedRun) return;

        if (selectedRun.task_type === "regression") {

            setSelectedModels(REGRESSION_MODELS);
            setSelectionMetric("rmse");

        } else {

            setSelectedModels(CLASSIFICATION_MODELS);
            setSelectionMetric("f1_weighted");

        }
    }


    async function handleRefreshPreprocessingRuns() {

        setLoadingPipelines(true);
        setPipelineError(null);

        try {

            const response = await listPreprocessingRuns();

            const usableRuns = response.items.filter(
                hasSavedPipeline,
            );

            setPreprocessingRuns(usableRuns);

            const currentSelectionExists = usableRuns.some(
                run => run.id === selectedPreprocessingId,
            );

            if (!currentSelectionExists) {

                const nextRun = usableRuns[0];

                if (nextRun) {
                    handlePreprocessingSelection(nextRun.id);
                } else {
                    setSelectedPreprocessingId("");
                    setSelectedModels(CLASSIFICATION_MODELS);
                    setSelectionMetric("f1_weighted");
                }
            }

        } catch (err) {

            setPipelineError(
                getErrorMessage(err),
            );

        } finally {

            setLoadingPipelines(false);

        }
    }


    async function handleDeletePreprocessing(
        run: PreprocessingRun,
    ) {

        const confirmed = window.confirm(
            [
                `Delete preprocessing run ${run.id}?`,
                "",
                "This will permanently remove:",
                "- The preprocessing-run record",
                "- Its generated training dataset",
                "- Its generated test dataset",
                "- Its fitted preprocessing artifact",
                "- Its transformed output datasets, if any",
                "",
                "The original uploaded source dataset will be retained.",
                "",
                "The operation will be blocked if another workflow depends on it.",
            ].join("\n"),
        );

        if (!confirmed) return;

        setDeletingPreprocessingId(run.id);
        setPipelineError(null);

        try {

            await deletePreprocessingRun(run.id);

            const remainingRuns = preprocessingRuns.filter(
                item => item.id !== run.id,
            );

            setPreprocessingRuns(remainingRuns);

            if (selectedPreprocessingId === run.id) {

                const nextRun = remainingRuns[0];

                if (nextRun) {
                    handlePreprocessingSelection(nextRun.id);
                } else {
                    setSelectedPreprocessingId("");
                    setSelectedModels(CLASSIFICATION_MODELS);
                    setSelectionMetric("f1_weighted");
                }
            }

            setPipelineError(null);

        } catch (err) {

            setPipelineError(
                getErrorMessage(err),
            );

        } finally {

            setDeletingPreprocessingId(null);

        }
    }


    async function handleDeleteTraining(
        run: TrainingRun,
    ) {

        if (
            run.status === "queued" ||
            run.status === "running"
        ) {
            setHistoryError(
                "An active training experiment cannot be deleted.",
            );
            return;
        }

        const confirmed = window.confirm(
            [
                `Delete training run ${run.id}?`,
                "",
                "This will remove its ModelOps training-history record.",
                "Its associated MLflow runs will be marked deleted.",
                "Underlying MLflow artifacts may remain until garbage collection.",
                "",
                "The operation will be blocked if a registered model depends on it.",
            ].join("\n"),
        );

        if (!confirmed) return;

        setDeletingTrainingId(run.id);
        setHistoryError(null);

        try {

            await deleteTrainingRun(run.id);

            setTrainingRuns(previous =>
                previous.filter(item => item.id !== run.id),
            );

            setTotalTrainingRuns(previous =>
                Math.max(0, previous - 1),
            );

            if (selectedTrainingRunId === run.id) {
                setSelectedTrainingRunId("");
            }

        } catch (err) {

            setHistoryError(
                getErrorMessage(err),
            );

        } finally {

            setDeletingTrainingId(null);

        }
    }



    // -----------------------------------
    // SUBMIT TRAINING
    // -----------------------------------

    async function handleStartTraining() {

        if (!selectedPreprocessingRun) {
            setSubmitError("Select a preprocessing run.");
            return;
        }

        if (selectedModels.length === 0) {
            setSubmitError("Select at least one model.");
            return;
        }

        if (
            !Number.isInteger(Number(cvFolds)) ||
            Number(cvFolds) < 2 ||
            Number(cvFolds) > 5
        ) {
            setSubmitError("CV folds must be between 2 and 5.");
            return;
        }

        if (
            !Number.isInteger(Number(randomState)) ||
            Number(randomState) < 0
        ) {
            setSubmitError("Random state must be a non-negative integer.");
            return;
        }

        setSubmitting(true);
        setSubmitError(null);

        try {

            const config: TrainingRequest = {
                model_names: selectedModels,
                cv_folds: Number(cvFolds),
                random_state: Number(randomState),
                selection_metric: selectionMetric,
            };

            const created = await createTrainingRun(
                selectedPreprocessingRun.id,
                config,
            );

            setTrainingRuns((previous) => [
                created,
                ...previous.filter(
                    (run) => run.id !== created.id,
                ),
            ]);

            setTotalTrainingRuns((previous) => previous + 1);

            setSelectedTrainingRunId(created.id);

            // Refresh shortly after queuing to pick up worker status.
            void refreshTrainingRuns();

        } catch (error) {

            setSubmitError(getErrorMessage(error));

        } finally {

            setSubmitting(false);

        }
    }


    function toggleModel(
        model: ModelName,
        checked: boolean,
    ) {

        setSelectedModels((previous) => {

            if (checked) {
                return previous.includes(model)
                    ? previous
                    : [...previous, model];
            }

            return previous.filter(
                (item) => item !== model,
            );

        });
    }


    // -----------------------------------
    // SUMMARY
    // -----------------------------------

    const completedCount = trainingRuns.filter(
        (run) => run.status === "completed",
    ).length;

    const failedCount = trainingRuns.filter(
        (run) => run.status === "failed",
    ).length;

    const activeCount = trainingRuns.filter(
        (run) =>
            run.status === "queued" ||
            run.status === "running",
    ).length;


    // -----------------------------------
    // UI
    // -----------------------------------

    const inputClass =
        "mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-3 py-3 text-sm text-slate-200 outline-none focus:border-indigo-400";

    const labelClass =
        "text-sm font-medium text-slate-300";


    return (

        <section className="space-y-7">

            <WorkspaceSectionCard
                eyebrow="MODEL DEVELOPMENT"
                title="Training workspace"
                description="Configure classification and regression experiments, select candidate algorithms, run cross-validation, compare evaluation metrics and track experiment results through MLflow."
                imageSrc="/images/modelops-training.webp"
                imageAlt="Machine learning model training and experiment comparison"
            />


            {/* SUMMARY CARDS */}

            <div className="grid gap-4 sm:grid-cols-3">

                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">

                    <p className="text-sm text-slate-500">
                        Total experiments
                    </p>

                    <p className="mt-2 text-3xl font-bold tabular-nums">
                        {totalTrainingRuns}
                    </p>

                </div>

                <div className="rounded-xl border border-emerald-400/10 bg-emerald-400/[0.025] p-5">

                    <p className="text-sm text-slate-500">
                        Completed
                    </p>

                    <p className="mt-2 text-3xl font-bold tabular-nums text-emerald-400">
                        {completedCount}
                    </p>

                </div>

                <div className="rounded-xl border border-blue-400/10 bg-blue-400/[0.025] p-5">

                    <p className="text-sm text-slate-500">
                        Active jobs
                    </p>

                    <p className="mt-2 text-3xl font-bold tabular-nums text-blue-400">
                        {activeCount}
                    </p>

                </div>

            </div>

            <TrainingHistoryStatusChart
                runs={trainingRuns}
                totalRuns={totalTrainingRuns}
                loading={loadingHistory}
            />


            {/* TRAINING CONFIGURATION */}

            <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">

                <div className="border-b border-white/10 p-6">

                    <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                        Experiment Configuration
                    </p>

                    <h3 className="mt-2 text-lg font-semibold">
                        Start a new experiment
                    </h3>

                    <p className="mt-1 text-sm text-slate-500">
                        Select an existing preprocessing run and configure
                        the candidate models.
                    </p>

                </div>


                <div className="space-y-7 p-6">

                    {/* PREPROCESSING RUN */}

                    <div>

                        <div className="flex flex-wrap items-center justify-between gap-3">

                            <label className={labelClass}>
                                Prepared dataset / preprocessing run
                            </label>

                            <div className="flex items-center gap-2">

                                <button
                                    type="button"
                                    onClick={handleRefreshPreprocessingRuns}
                                    disabled={loadingPipelines}
                                    className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
                                >
                                    {loadingPipelines ? "Refreshing..." : "Refresh"}
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        if (selectedPreprocessingRun) {
                                            void handleDeletePreprocessing(
                                                selectedPreprocessingRun,
                                            );
                                        }
                                    }}
                                    disabled={
                                        !selectedPreprocessingRun ||
                                        deletingPreprocessingId !== null
                                    }
                                    className="rounded-lg border border-red-400/20 px-3 py-2 text-xs font-medium text-red-300 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    {deletingPreprocessingId
                                        ? "Deleting..."
                                        : "Delete selected"}
                                </button>

                            </div>

                        </div>


                        {loadingPipelines ? (

                            <div className="mt-3 rounded-lg border border-white/10 p-4 text-sm text-slate-500">
                                Loading saved preprocessing runs...
                            </div>

                        ) : preprocessingRuns.length === 0 ? (

                            <div className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/5 p-5">

                                <p className="text-sm font-semibold text-amber-400">
                                    No reusable preprocessing runs found
                                </p>

                                <p className="mt-2 text-xs leading-5 text-slate-400">
                                    Upload a dataset, open Prepare, and create
                                    a preprocessing run before starting training.
                                </p>

                            </div>

                        ) : (

                            <select
                                value={selectedPreprocessingId}
                                onChange={(event) =>
                                    handlePreprocessingSelection(event.target.value)
                                }
                                className={inputClass}
                            >

                                {preprocessingRuns.map((run) => (

                                    <option
                                        key={run.id}
                                        value={run.id}
                                    >
                                        {run.target_column}
                                        {" · "}
                                        {run.task_type}
                                        {" · "}
                                        {run.train_rows.toLocaleString()} train rows
                                        {" · "}
                                        {formatDate(run.created_at)}
                                    </option>

                                ))}

                            </select>

                        )}


                        {selectedPreprocessingRun && (

                            <div className="mt-4 grid gap-3 sm:grid-cols-4">

                                {[
                                    {
                                        label: "Problem type",
                                        value: selectedPreprocessingRun.task_type,
                                    },
                                    {
                                        label: "Target",
                                        value: selectedPreprocessingRun.target_column,
                                    },
                                    {
                                        label: "Training rows",
                                        value: selectedPreprocessingRun.train_rows.toLocaleString(),
                                    },
                                    {
                                        label: "Features",
                                        value: selectedPreprocessingRun.feature_columns.length.toLocaleString(),
                                    },
                                ].map((item) => (

                                    <div
                                        key={item.label}
                                        className="rounded-lg border border-white/10 bg-[#080b12] p-3"
                                    >

                                        <p className="text-xs text-slate-500">
                                            {item.label}
                                        </p>

                                        <p className="mt-1 truncate text-sm font-semibold capitalize text-slate-200">
                                            {item.value}
                                        </p>

                                    </div>

                                ))}

                            </div>

                        )}

                    </div>


                    {/* MODEL SELECTION */}

                    <div>

                        <div className="flex flex-wrap items-center justify-between gap-2">

                            <div>

                                <h4 className="font-semibold">
                                    Candidate algorithms
                                </h4>

                                <p className="mt-1 text-xs text-slate-500">
                                    Select the models to compare.
                                </p>

                            </div>

                            <span className="text-xs text-slate-500">
                                {selectedModels.length} selected
                            </span>

                        </div>


                        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">

                            {availableModels.map((model) => (

                                <label
                                    key={model}
                                    className={`flex cursor-pointer items-center gap-3 rounded-lg border p-4 transition ${selectedModels.includes(model)
                                        ? "border-indigo-400/40 bg-indigo-500/[0.08]"
                                        : "border-white/10 bg-[#080b12] hover:border-white/20"
                                        }`}
                                >

                                    <input
                                        type="checkbox"
                                        checked={selectedModels.includes(model)}
                                        onChange={(event) =>
                                            toggleModel(
                                                model,
                                                event.target.checked,
                                            )
                                        }
                                        className="h-4 w-4 accent-indigo-500"
                                    />

                                    <span className="text-sm font-medium text-slate-200">
                                        {MODEL_LABELS[model]}
                                    </span>

                                </label>

                            ))}

                        </div>

                    </div>


                    {/* CV AND METRIC CONFIG */}

                    <div>

                        <h4 className="font-semibold">
                            Evaluation configuration
                        </h4>

                        <div className="mt-4 grid gap-5 sm:grid-cols-3">

                            <div>

                                <label className={labelClass}>
                                    Cross-validation folds
                                </label>

                                <select
                                    value={cvFolds}
                                    onChange={(event) =>
                                        setCvFolds(event.target.value)
                                    }
                                    className={inputClass}
                                >
                                    <option value="2">2 folds</option>
                                    <option value="3">3 folds</option>
                                    <option value="4">4 folds</option>
                                    <option value="5">5 folds</option>
                                </select>

                            </div>


                            <div>

                                <label className={labelClass}>
                                    Random state
                                </label>

                                <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={randomState}
                                    onChange={(event) =>
                                        setRandomState(event.target.value)
                                    }
                                    className={inputClass}
                                />

                            </div>


                            <div>

                                <label className={labelClass}>
                                    Model selection metric
                                </label>

                                <select
                                    value={selectionMetric}
                                    onChange={(event) =>
                                        setSelectionMetric(
                                            event.target.value as SelectionMetric,
                                        )
                                    }
                                    className={inputClass}
                                >

                                    {availableMetrics.map((metric) => (

                                        <option
                                            key={metric}
                                            value={metric}
                                        >
                                            {METRIC_LABELS[metric]}
                                        </option>

                                    ))}

                                </select>

                            </div>

                        </div>

                    </div>


                    {/* EXPLANATION */}

                    <div className="rounded-lg border border-blue-400/10 bg-blue-400/[0.035] p-4">

                        <p className="text-sm font-medium text-blue-300">
                            Experiment evaluation strategy
                        </p>

                        <p className="mt-2 text-xs leading-6 text-slate-400">
                            Models are compared using cross-validation on
                            the training dataset. The best candidate is then
                            refitted using the complete training dataset and
                            evaluated once on the held-out test dataset.
                            Test metrics are not used for model selection.
                        </p>

                    </div>


                    {pipelineError && (

                        <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-4 text-sm text-red-400">
                            {pipelineError}
                        </div>

                    )}


                    {submitError && (

                        <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-4 text-sm text-red-400">
                            {submitError}
                        </div>

                    )}


                    <button
                        onClick={handleStartTraining}
                        disabled={
                            submitting ||
                            loadingPipelines ||
                            preprocessingRuns.length === 0 ||
                            !selectedPreprocessingRun ||
                            selectedModels.length === 0
                        }
                        className="w-full rounded-lg bg-indigo-500 px-5 py-3.5 font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >

                        {submitting
                            ? "Submitting experiment..."
                            : "Start Training Experiment"}

                    </button>

                </div>

            </div>


            {/* TRAINING HISTORY */}

            <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">

                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-6">

                    <div>

                        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                            Experiment Tracking
                        </p>

                        <h3 className="mt-2 text-lg font-semibold">
                            Training History
                        </h3>

                        <p className="mt-1 text-sm text-slate-500">
                            Previously submitted experiments and their results.
                        </p>

                    </div>


                    <div className="flex flex-wrap items-center gap-2">
                        <a
                            href="http://localhost:5000"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-lg border border-indigo-400/20 px-3 py-2 text-xs font-semibold text-indigo-300 transition hover:bg-indigo-500/[0.06]"
                        >
                            Open MLflow ↗
                        </a>

                        <button
                            type="button"
                            onClick={() => {
                                setLoadingHistory(true);
                                void refreshTrainingRuns();
                            }}
                            disabled={loadingHistory}
                            className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
                        >
                            {loadingHistory ? "Refreshing..." : "Refresh"}
                        </button>
                    </div>

                </div>


                {historyError && (

                    <div className="m-5 rounded-lg border border-red-500/20 bg-red-500/5 p-4 text-sm text-red-400">
                        {historyError}
                    </div>

                )}


                {loadingHistory && trainingRuns.length === 0 ? (

                    <div className="p-10 text-center text-sm text-slate-500">
                        Loading training history...
                    </div>

                ) : trainingRuns.length === 0 ? (

                    <div className="p-12 text-center">

                        <p className="font-medium text-slate-300">
                            No experiments yet
                        </p>

                        <p className="mt-2 text-sm text-slate-500">
                            Configure your first experiment above.
                        </p>

                    </div>

                ) : (

                    <div className="overflow-x-auto">

                        <table className="w-full min-w-[750px] text-left text-sm">

                            <thead className="bg-white/[0.035] text-xs uppercase tracking-wider text-slate-500">

                                <tr>
                                    <th className="px-6 py-4">Experiment</th>
                                    <th className="px-6 py-4">Status</th>
                                    <th className="px-6 py-4">Best model</th>
                                    <th className="px-6 py-4">Created</th>
                                    <th className="px-6 py-4">Actions</th>
                                </tr>

                            </thead>


                            <tbody className="divide-y divide-white/5">

                                {trainingRuns.map((run) => (

                                    <tr
                                        key={run.id}
                                        className={`transition ${selectedTrainingRunId === run.id
                                            ? "bg-indigo-500/[0.04]"
                                            : "hover:bg-white/[0.02]"
                                            }`}
                                    >

                                        <td className="px-6 py-4">

                                            <p className="font-medium text-slate-200">
                                                {run.id.slice(0, 13)}
                                            </p>

                                            <p className="mt-1 text-xs text-slate-500">
                                                {run.config.model_names.length} candidate models
                                                {" · "}
                                                {run.config.cv_folds} CV folds
                                            </p>

                                        </td>


                                        <td className="px-6 py-4">
                                            <StatusBadge status={run.status} />
                                        </td>


                                        <td className="px-6 py-4 text-slate-300">
                                            {run.best_model_name
                                                ? formatModel(run.best_model_name)
                                                : "—"}
                                        </td>


                                        <td className="px-6 py-4 text-xs text-slate-400">
                                            {formatDate(run.created_at)}
                                        </td>


                                        <td className="px-6 py-4">

                                            <div className="flex items-center gap-2">

                                                <button
                                                    onClick={() =>
                                                        setSelectedTrainingRunId(run.id)
                                                    }
                                                    className="rounded-md border border-indigo-400/20 px-3 py-2 text-xs font-medium text-indigo-300 transition hover:bg-indigo-500/10"
                                                >
                                                    View results
                                                </button>

                                                <button
                                                    onClick={() => {
                                                        void handleDeleteTraining(run);
                                                    }}
                                                    disabled={
                                                        deletingTrainingId === run.id ||
                                                        run.status === "queued" ||
                                                        run.status === "running"
                                                    }
                                                    className="rounded-md border border-red-400/20 px-3 py-2 text-xs font-medium text-red-300 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-30"
                                                >
                                                    {deletingTrainingId === run.id
                                                        ? "Deleting..."
                                                        : "Delete"}
                                                </button>

                                            </div>

                                        </td>

                                    </tr>

                                ))}

                            </tbody>

                        </table>

                    </div>

                )}

            </div>


            {/* SELECTED EXPERIMENT */}

            {selectedTrainingRun && (

                <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">

                    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 p-6">

                        <div>

                            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                                Experiment Details
                            </p>

                            <h3 className="mt-2 text-lg font-semibold">
                                {selectedTrainingRun.best_model_name
                                    ? formatModel(selectedTrainingRun.best_model_name)
                                    : "Training experiment"}
                            </h3>

                            <p className="mt-1 break-all font-mono text-xs text-slate-500">
                                {selectedTrainingRun.id}
                            </p>

                        </div>

                        <StatusBadge status={selectedTrainingRun.status} />

                    </div>


                    <div className="space-y-6 p-6">

                        {(selectedTrainingRun.status === "queued" ||
                            selectedTrainingRun.status === "running") && (

                                <div className="rounded-lg border border-blue-400/20 bg-blue-400/[0.05] p-5">

                                    <p className="font-medium text-blue-300">
                                        {selectedTrainingRun.status === "queued"
                                            ? "Experiment is waiting in the queue."
                                            : "Models are currently being evaluated."}
                                    </p>

                                    <p className="mt-2 text-xs leading-5 text-slate-400">
                                        This workspace refreshes automatically while
                                        training jobs are active.
                                    </p>

                                </div>

                            )}


                        {selectedTrainingRun.status === "failed" && (

                            <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-5">

                                <p className="font-semibold text-red-400">
                                    Training failed
                                </p>

                                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-400">
                                    {selectedTrainingRun.error_message ??
                                        "No error details were returned."}
                                </p>

                            </div>

                        )}


                        {selectedTrainingRun.status === "completed" &&
                            selectedTrainingRun.results && (

                                <div className="space-y-6">

                                    {/* BEST MODEL */}

                                    <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.045] p-5">

                                        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                                            Selected model
                                        </p>

                                        <h4 className="mt-2 text-2xl font-bold">
                                            {formatModel(
                                                selectedTrainingRun.results.best_model_name,
                                            )}
                                        </h4>

                                        <p className="mt-2 text-sm text-slate-400">
                                            Selected using{" "}
                                            {METRIC_LABELS[
                                                selectedTrainingRun.results.selection_metric
                                            ] ?? selectedTrainingRun.results.selection_metric}
                                            {" "}
                                            from cross-validation.
                                        </p>

                                    </div>

                                    {/* TRAINING ANALYTICS */}

                                    <TrainingAnalyticsCharts
                                        key={selectedTrainingRun.id}
                                        results={selectedTrainingRun.results}
                                    />


                                    {/* TEST METRICS */}

                                    <div>

                                        <div className="mb-4">

                                            <h4 className="font-semibold">
                                                Held-out test performance
                                            </h4>

                                            <p className="mt-1 text-xs text-slate-500">
                                                Final evaluation of the selected model.
                                            </p>

                                        </div>


                                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">

                                            {Object.entries(
                                                selectedTrainingRun.results.test_metrics,
                                            ).map(([metric, value]) => (

                                                <MetricCard
                                                    key={metric}
                                                    label={
                                                        METRIC_LABELS[metric] ?? metric
                                                    }
                                                    value={formatMetric(metric, value)}
                                                />

                                            ))}

                                        </div>

                                    </div>


                                    {/* CANDIDATE COMPARISON */}

                                    <div>

                                        <div className="mb-4">

                                            <h4 className="font-semibold">
                                                Candidate comparison
                                            </h4>

                                            <p className="mt-1 text-xs text-slate-500">
                                                Cross-validation mean and standard
                                                deviation on the training dataset.
                                                Lower values are better for MAE and RMSE.
                                            </p>

                                        </div>


                                        <CandidateTable
                                            candidates={
                                                selectedTrainingRun.results.candidate_results
                                            }
                                            selectedMetric={
                                                selectedTrainingRun.results.selection_metric
                                            }
                                            bestModel={
                                                selectedTrainingRun.results.best_model_name
                                            }
                                        />

                                    </div>


                                    {/* EXPERIMENT DETAILS */}

                                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">

                                        <MetricCard
                                            label="Training rows"
                                            value={selectedTrainingRun.results.train_rows.toLocaleString()}
                                        />

                                        <MetricCard
                                            label="Test rows"
                                            value={selectedTrainingRun.results.test_rows.toLocaleString()}
                                        />

                                        <MetricCard
                                            label="Features"
                                            value={selectedTrainingRun.results.feature_count.toLocaleString()}
                                        />

                                        <MetricCard
                                            label="CV folds"
                                            value={selectedTrainingRun.results.cv_folds.toString()}
                                        />

                                    </div>


                                    {/* MLFLOW REFERENCES */}

                                    <div className="rounded-lg border border-white/10 bg-[#080b12] p-5">

                                        <h4 className="font-semibold">
                                            MLflow references
                                        </h4>

                                        <div className="mt-4 space-y-3 text-xs">

                                            <div>

                                                <p className="text-slate-500">
                                                    Parent run ID
                                                </p>

                                                <p className="mt-1 break-all font-mono text-slate-300">
                                                    {selectedTrainingRun.mlflow_run_id}
                                                </p>

                                            </div>


                                            <div>

                                                <p className="text-slate-500">
                                                    Model URI
                                                </p>

                                                <p className="mt-1 break-all font-mono text-emerald-300">
                                                    {selectedTrainingRun.model_uri}
                                                </p>

                                            </div>


                                            <a
                                                href="http://localhost:5000"
                                                target="_blank"
                                                rel="noreferrer"
                                                className="inline-block pt-2 font-medium text-indigo-300 hover:text-indigo-200"
                                            >
                                                Inspect experiment in MLflow ↗
                                            </a>

                                        </div>

                                    </div>

                                </div>

                            )}

                    </div>

                </div>

            )}

            {failedCount > 0 && (
                <p className="text-xs text-slate-600">
                    {failedCount} experiment(s) failed. Select a run above to inspect its error.
                </p>
            )}

        </section>

    );
}
