import { useMemo, useState } from "react";
import type { ReactNode } from "react";

import type {
    CandidateResult,
    SelectionMetric,
    TrainingResults,
    TrainingRun,
} from "../services/training";

interface ResultsProps {
    results: TrainingResults;
}

interface StatusProps {
    runs: TrainingRun[];
    totalRuns: number;
    loading?: boolean;
}

interface CandidatePoint {
    modelName: string;
    mean: number;
    std: number;
    mlflowRunId?: string | null;
}

const CLASSIFICATION_METRICS: SelectionMetric[] = [
    "accuracy",
    "precision_weighted",
    "recall_weighted",
    "f1_weighted",
];

const REGRESSION_METRICS: SelectionMetric[] = [
    "mae",
    "rmse",
    "r2",
];

const METRIC_LABELS: Record<SelectionMetric, string> = {
    accuracy: "Accuracy",
    precision_weighted: "Weighted precision",
    recall_weighted: "Weighted recall",
    f1_weighted: "Weighted F1",
    mae: "Mean absolute error",
    rmse: "Root mean squared error",
    r2: "R² score",
};

const MODEL_LABELS: Record<string, string> = {
    logistic_regression: "Logistic Regression",
    linear_regression: "Linear Regression",
    decision_tree: "Decision Tree",
    random_forest: "Random Forest",
    extra_trees: "Extra Trees",
};

const STATUS_META = [
    { key: "completed", label: "Completed", color: "#34d399" },
    { key: "running", label: "Running", color: "#60a5fa" },
    { key: "queued", label: "Queued", color: "#fbbf24" },
    { key: "failed", label: "Failed", color: "#fb7185" },
] as const;

function isRateMetric(metric: SelectionMetric): boolean {
    return CLASSIFICATION_METRICS.includes(metric);
}

function isLowerBetter(metric: SelectionMetric): boolean {
    return metric === "mae" || metric === "rmse";
}

function formatMetric(metric: SelectionMetric, value: number): string {
    if (isRateMetric(metric)) {
        return `${(value * 100).toFixed(2)}%`;
    }

    return value.toLocaleString(undefined, {
        maximumFractionDigits: 4,
    });
}

function formatAxisValue(metric: SelectionMetric, value: number): string {
    if (isRateMetric(metric)) {
        return `${(value * 100).toFixed(0)}%`;
    }

    return value.toLocaleString(undefined, {
        maximumFractionDigits: 2,
    });
}

function formatModel(name: string): string {
    return MODEL_LABELS[name] ?? name.replaceAll("_", " ");
}

function clamp(value: number, minimum: number, maximum: number): number {
    return Math.min(maximum, Math.max(minimum, value));
}

function ChartPanel({
    eyebrow,
    title,
    description,
    action,
    children,
}: {
    eyebrow?: string;
    title: string;
    description: string;
    action?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className="min-w-0 rounded-2xl border border-white/[0.07] bg-[#0d1420] p-5 sm:p-6">
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    {eyebrow && (
                        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-300">
                            {eyebrow}
                        </p>
                    )}
                    <h4 className="mt-1 text-sm font-semibold text-slate-100">
                        {title}
                    </h4>
                    <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">
                        {description}
                    </p>
                </div>
                {action}
            </div>
            {children}
        </section>
    );
}

function EmptyState({ children }: { children: ReactNode }) {
    return (
        <div className="flex min-h-28 items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-white/[0.015] px-5 py-7 text-center text-xs leading-5 text-slate-500">
            {children}
        </div>
    );
}

function makeDomain(
    metric: SelectionMetric,
    points: CandidatePoint[],
    extraValues: number[] = [],
): { minimum: number; maximum: number } {
    const values = [
        ...points.flatMap((point) => [point.mean - point.std, point.mean + point.std]),
        ...extraValues.filter(Number.isFinite),
    ];

    if (isRateMetric(metric)) {
        return { minimum: 0, maximum: 1 };
    }

    if (metric === "r2") {
        const minimum = Math.min(0, ...values);
        const maximum = Math.max(1, ...values);
        const padding = Math.max((maximum - minimum) * 0.04, 0.02);
        return {
            minimum: minimum - padding,
            maximum: maximum + padding,
        };
    }

    const maximumValue = Math.max(0, ...values);
    return {
        minimum: 0,
        maximum: maximumValue > 0 ? maximumValue * 1.12 : 1,
    };
}

function getPosition(
    value: number,
    domain: { minimum: number; maximum: number },
): number {
    const span = domain.maximum - domain.minimum;
    if (!Number.isFinite(span) || span <= 0) return 50;
    return clamp(((value - domain.minimum) / span) * 100, 0, 100);
}

function MetricAxis({
    metric,
    domain,
}: {
    metric: SelectionMetric;
    domain: { minimum: number; maximum: number };
}) {
    const ticks = Array.from({ length: 5 }, (_, index) =>
        domain.minimum + ((domain.maximum - domain.minimum) * index) / 4,
    );

    return (
        <div className="ml-0 flex justify-between text-[10px] tabular-nums text-slate-600 md:ml-[190px]">
            {ticks.map((tick, index) => (
                <span key={`${index}-${tick}`}>
                    {formatAxisValue(metric, tick)}
                </span>
            ))}
        </div>
    );
}

function CandidateComparisonChart({ results }: ResultsProps) {
    const metricOptions = results.task_type === "regression"
        ? REGRESSION_METRICS
        : CLASSIFICATION_METRICS;

    const [selectedMetric, setSelectedMetric] = useState<SelectionMetric>(
        results.selection_metric as SelectionMetric,
    );

    const activeMetric = metricOptions.includes(selectedMetric)
        ? selectedMetric
        : results.selection_metric as SelectionMetric;

    const candidates = useMemo<CandidatePoint[]>(() => {
        const points = results.candidate_results.reduce<CandidatePoint[]>(
            (items, candidate: CandidateResult) => {
                if (candidate.status !== "completed") return items;

                const summary = candidate.cv_metrics?.[activeMetric];
                if (
                    !summary ||
                    !Number.isFinite(summary.mean) ||
                    !Number.isFinite(summary.std)
                ) {
                    return items;
                }

                items.push({
                    modelName: candidate.model_name,
                    mean: summary.mean,
                    std: Math.max(0, summary.std),
                    mlflowRunId: candidate.mlflow_run_id,
                });

                return items;
            },
            [],
        );

        return points.sort((a, b) =>
            isLowerBetter(activeMetric)
                ? a.mean - b.mean
                : b.mean - a.mean,
        );
    }, [results.candidate_results, activeMetric]);

    const domain = makeDomain(activeMetric, candidates);
    const hasSelectedMetric = activeMetric === results.selection_metric;

    return (
        <ChartPanel
            eyebrow="MODEL COMPARISON"
            title="Cross-validation performance"
            description="Compare candidate algorithms using the mean score across training folds. Whiskers show ± one standard deviation across folds."
            action={(
                <label className="flex items-center gap-2 text-[10px] font-medium text-slate-500">
                    Metric
                    <select
                        value={activeMetric}
                        onChange={(event) => setSelectedMetric(event.target.value as SelectionMetric)}
                        className="max-w-[190px] rounded-lg border border-white/10 bg-[#080d16] px-3 py-2 text-xs text-slate-200 outline-none transition focus:border-indigo-400/40"
                    >
                        {metricOptions.map((metric) => (
                            <option key={metric} value={metric}>
                                {METRIC_LABELS[metric]}
                            </option>
                        ))}
                    </select>
                </label>
            )}
        >
            {candidates.length === 0 ? (
                <EmptyState>
                    No completed candidate results contain this metric yet. The chart will appear after a successful training experiment.
                </EmptyState>
            ) : (
                <div className="space-y-5">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10px] text-slate-500">
                        <span className="flex items-center gap-2">
                            <span className="size-2.5 rounded-full bg-indigo-300" />
                            CV mean
                        </span>
                        <span className="flex items-center gap-2">
                            <span className="h-[3px] w-5 rounded-full bg-slate-400" />
                            ± 1 standard deviation
                        </span>
                        <span className="text-slate-600">
                            {isLowerBetter(activeMetric) ? "Lower is better" : "Higher is better"}
                        </span>
                    </div>

                    <div className="space-y-5">
                        {candidates.map((candidate, index) => {
                            const selected = candidate.modelName === results.best_model_name;
                            const lower = Math.max(domain.minimum, candidate.mean - candidate.std);
                            const upper = Math.min(domain.maximum, candidate.mean + candidate.std);
                            const left = getPosition(lower, domain);
                            const right = getPosition(upper, domain);
                            const meanPosition = getPosition(candidate.mean, domain);
                            const color = selected ? "#34d399" : "#818cf8";

                            return (
                                <div
                                    key={candidate.modelName}
                                    className="grid min-w-0 gap-2 md:grid-cols-[174px_minmax(0,1fr)_142px] md:items-center md:gap-4"
                                >
                                    <div className="flex min-w-0 items-center gap-2">
                                        <span className="w-5 shrink-0 text-[10px] tabular-nums text-slate-600">
                                            {String(index + 1).padStart(2, "0")}
                                        </span>
                                        <div className="min-w-0">
                                            <p className="truncate text-xs font-semibold text-slate-200">
                                                {formatModel(candidate.modelName)}
                                            </p>
                                            {selected && (
                                                <p className="mt-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-400">
                                                    Selected model
                                                </p>
                                            )}
                                            {!hasSelectedMetric && index === 0 && (
                                                <p className="mt-0.5 text-[9px] font-semibold uppercase tracking-wider text-indigo-300">
                                                    Top on this metric
                                                </p>
                                            )}
                                        </div>
                                    </div>

                                    <div
                                        className="relative h-8 min-w-0 rounded-md"
                                        role="img"
                                        aria-label={`${formatModel(candidate.modelName)}: ${formatMetric(activeMetric, candidate.mean)} mean, standard deviation ${formatMetric(activeMetric, candidate.std)}`}
                                        title={`${formatModel(candidate.modelName)} · ${formatMetric(activeMetric, candidate.mean)} ± ${formatMetric(activeMetric, candidate.std)}`}
                                    >
                                        <div className="absolute inset-0 grid grid-cols-5">
                                            {Array.from({ length: 5 }, (_, tick) => (
                                                <span
                                                    key={tick}
                                                    className={`h-full border-l border-dashed ${tick === 0 ? "border-white/[0.12]" : "border-white/[0.055]"}`}
                                                />
                                            ))}
                                        </div>

                                        <div className="absolute left-0 right-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/[0.055]" />

                                        <div
                                            className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full"
                                            style={{
                                                left: `${left}%`,
                                                width: `${Math.max(upper > lower ? right - left : 0.7, 0.7)}%`,
                                                backgroundColor: color,
                                                opacity: 0.9,
                                            }}
                                        />

                                        <span
                                            className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0d1420] shadow-[0_0_10px_rgba(129,140,248,0.25)]"
                                            style={{
                                                left: `${meanPosition}%`,
                                                backgroundColor: color,
                                            }}
                                        />
                                    </div>

                                    <div className="pl-7 text-left md:pl-0 md:text-right">
                                        <p className={`text-xs font-semibold tabular-nums ${selected ? "text-emerald-300" : "text-slate-200"}`}>
                                            {formatMetric(activeMetric, candidate.mean)}
                                        </p>
                                        <p className="mt-0.5 text-[10px] text-slate-600 tabular-nums">
                                            ± {formatMetric(activeMetric, candidate.std)} SD
                                        </p>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    <MetricAxis metric={activeMetric} domain={domain} />

                    <div className="rounded-lg border border-white/[0.055] bg-white/[0.015] px-3 py-2.5 text-[10px] leading-5 text-slate-500">
                        {hasSelectedMetric
                            ? `The selected model was chosen using ${METRIC_LABELS[activeMetric]}.`
                            : `The chart is ranked by ${METRIC_LABELS[activeMetric]}, but the final model was selected using ${METRIC_LABELS[results.selection_metric as SelectionMetric] ?? results.selection_metric}.`}
                        {" "}Standard deviation describes fold-to-fold variability; it is not a confidence interval.
                    </div>
                </div>
            )}
        </ChartPanel>
    );
}

function ValidationTestChart({ results }: ResultsProps) {
    const metricOptions = results.task_type === "regression"
        ? REGRESSION_METRICS
        : CLASSIFICATION_METRICS;

    const [selectedMetric, setSelectedMetric] = useState<SelectionMetric>(
        results.selection_metric as SelectionMetric,
    );

    const activeMetric = metricOptions.includes(selectedMetric)
        ? selectedMetric
        : results.selection_metric as SelectionMetric;

    const candidateBest = results.candidate_results.find(
        (candidate) => candidate.model_name === results.best_model_name && candidate.status === "completed",
    );

    const cvSummary = results.best_cv_metrics?.[activeMetric]
        ?? candidateBest?.cv_metrics?.[activeMetric];
    const testValue = results.test_metrics?.[activeMetric];

    const hasMetrics = Boolean(
        cvSummary &&
        Number.isFinite(cvSummary.mean) &&
        Number.isFinite(cvSummary.std) &&
        typeof testValue === "number" &&
        Number.isFinite(testValue),
    );

    const cvMean = hasMetrics ? cvSummary!.mean : 0;
    const cvStd = hasMetrics ? Math.max(0, cvSummary!.std) : 0;
    const heldOutValue = hasMetrics ? testValue as number : 0;
    const domain = makeDomain(
        activeMetric,
        hasMetrics
            ? [{ modelName: results.best_model_name, mean: cvMean, std: cvStd }]
            : [],
        hasMetrics ? [heldOutValue] : [],
    );

    const cvLower = Math.max(domain.minimum, cvMean - cvStd);
    const cvUpper = Math.min(domain.maximum, cvMean + cvStd);
    const cvLeft = getPosition(cvLower, domain);
    const cvRight = getPosition(cvUpper, domain);
    const cvPosition = getPosition(cvMean, domain);
    const testPosition = getPosition(heldOutValue, domain);
    const difference = heldOutValue - cvMean;
    const tolerance = Math.max(Math.abs(cvMean) * 0.005, 0.00001);

    let gapDescription = "The test result is close to the cross-validation mean.";
    if (Math.abs(difference) > tolerance) {
        if (isLowerBetter(activeMetric)) {
            gapDescription = difference > 0
                ? "The held-out test error is higher than the cross-validation mean."
                : "The held-out test error is lower than the cross-validation mean.";
        } else {
            gapDescription = difference > 0
                ? "The held-out test score is higher than the cross-validation mean."
                : "The held-out test score is lower than the cross-validation mean.";
        }
    }

    return (
        <ChartPanel
            eyebrow="GENERALIZATION CHECK"
            title="Validation vs. held-out test performance"
            description="Compare the selected model's average cross-validation score with its single evaluation on the untouched test partition."
            action={(
                <label className="flex items-center gap-2 text-[10px] font-medium text-slate-500">
                    Metric
                    <select
                        value={activeMetric}
                        onChange={(event) => setSelectedMetric(event.target.value as SelectionMetric)}
                        className="max-w-[190px] rounded-lg border border-white/10 bg-[#080d16] px-3 py-2 text-xs text-slate-200 outline-none transition focus:border-indigo-400/40"
                    >
                        {metricOptions.map((metric) => (
                            <option key={metric} value={metric}>
                                {METRIC_LABELS[metric]}
                            </option>
                        ))}
                    </select>
                </label>
            )}
        >
            {!hasMetrics ? (
                <EmptyState>
                    Cross-validation and held-out test values for this metric are not available in the experiment result.
                </EmptyState>
            ) : (
                <div className="space-y-5">
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="rounded-xl border border-indigo-400/15 bg-indigo-400/[0.045] p-4">
                            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                                <span className="size-2 rounded-full bg-indigo-300" />
                                CV mean ± SD
                            </div>
                            <p className="mt-2 text-xl font-bold tabular-nums text-white">
                                {formatMetric(activeMetric, cvMean)}
                            </p>
                            <p className="mt-1 text-[10px] text-slate-500 tabular-nums">
                                ± {formatMetric(activeMetric, cvStd)} across {results.cv_folds} folds
                            </p>
                        </div>

                        <div className="rounded-xl border border-emerald-400/15 bg-emerald-400/[0.045] p-4">
                            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                                <span className="size-2 rotate-45 bg-emerald-300" />
                                Held-out test
                            </div>
                            <p className="mt-2 text-xl font-bold tabular-nums text-white">
                                {formatMetric(activeMetric, heldOutValue)}
                            </p>
                            <p className="mt-1 text-[10px] text-slate-500">
                                Selected model · {formatModel(results.best_model_name)}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10px] text-slate-500">
                        <span className="flex items-center gap-2">
                            <span className="size-2.5 rounded-full bg-indigo-300" />
                            CV mean, with ± SD range
                        </span>
                        <span className="flex items-center gap-2">
                            <span className="size-2.5 rotate-45 bg-emerald-300" />
                            Held-out test score
                        </span>
                    </div>

                    <div
                        className="relative h-12 rounded-lg"
                        role="img"
                        aria-label={`Cross-validation mean ${formatMetric(activeMetric, cvMean)} with standard deviation ${formatMetric(activeMetric, cvStd)}; held-out test ${formatMetric(activeMetric, heldOutValue)}`}
                    >
                        <div className="absolute inset-0 grid grid-cols-5">
                            {Array.from({ length: 5 }, (_, tick) => (
                                <span
                                    key={tick}
                                    className={`h-full border-l border-dashed ${tick === 0 ? "border-white/[0.12]" : "border-white/[0.055]"}`}
                                />
                            ))}
                        </div>
                        <div className="absolute left-0 right-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/[0.055]" />

                        <div
                            className="absolute top-1/2 h-[5px] -translate-y-1/2 rounded-full bg-indigo-300/80"
                            style={{
                                left: `${cvLeft}%`,
                                width: `${Math.max(cvRight - cvLeft, 0.7)}%`,
                            }}
                        />

                        <span
                            className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-[#0d1420] bg-indigo-300 shadow-[0_0_12px_rgba(165,180,252,0.4)]"
                            style={{ left: `${cvPosition}%` }}
                            title={`CV mean: ${formatMetric(activeMetric, cvMean)}`}
                        />

                        <span
                            className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border-2 border-[#0d1420] bg-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.35)]"
                            style={{ left: `${testPosition}%` }}
                            title={`Held-out test: ${formatMetric(activeMetric, heldOutValue)}`}
                        />
                    </div>

                    <MetricAxis metric={activeMetric} domain={domain} />

                    <p className="rounded-lg border border-white/[0.055] bg-white/[0.015] px-3 py-2.5 text-[10px] leading-5 text-slate-500">
                        {gapDescription} The test partition is used only after model selection; it does not determine which candidate is selected.
                    </p>
                </div>
            )}
        </ChartPanel>
    );
}

export function TrainingHistoryStatusChart({
    runs,
    totalRuns,
    loading = false,
}: StatusProps) {
    const counts = useMemo(
        () => STATUS_META.map((status) => ({
            ...status,
            count: runs.filter((run) => run.status === status.key).length,
        })),
        [runs],
    );

    const otherCount = runs.length - counts.reduce((sum, item) => sum + item.count, 0);
    const visibleCount = runs.length;

    return (
        <ChartPanel
            eyebrow="EXPERIMENT ACTIVITY"
            title="Training run status"
            description="Distribution of experiment states in the most recently loaded training history."
            action={(
                <span className="rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-1.5 text-[10px] text-slate-500">
                    {visibleCount.toLocaleString()} loaded · {totalRuns.toLocaleString()} total
                </span>
            )}
        >
            {visibleCount === 0 ? (
                <EmptyState>
                    {loading
                        ? "Loading experiment status..."
                        : "No training runs are available yet. Start an experiment to populate this chart."}
                </EmptyState>
            ) : (
                <div className="space-y-4">
                    <div
                        className="flex h-3 overflow-hidden rounded-full bg-white/[0.06]"
                        role="img"
                        aria-label={counts.map((item) => `${item.label}: ${item.count}`).join(", ")}
                    >
                        {counts.filter((item) => item.count > 0).map((item) => (
                            <span
                                key={item.key}
                                title={`${item.label}: ${item.count}`}
                                style={{
                                    width: `${(item.count / visibleCount) * 100}%`,
                                    backgroundColor: item.color,
                                }}
                            />
                        ))}
                        {otherCount > 0 && (
                            <span
                                title={`Other: ${otherCount}`}
                                style={{
                                    width: `${(otherCount / visibleCount) * 100}%`,
                                    backgroundColor: "#64748b",
                                }}
                            />
                        )}
                    </div>

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {counts.map((item) => (
                            <div key={item.key} className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-3">
                                <div className="flex items-center gap-2">
                                    <span className="size-2 rounded-full" style={{ backgroundColor: item.color }} />
                                    <p className="text-[10px] text-slate-500">{item.label}</p>
                                </div>
                                <p className="mt-2 text-xl font-bold tabular-nums text-slate-100">
                                    {item.count.toLocaleString()}
                                </p>
                            </div>
                        ))}
                    </div>

                    {otherCount > 0 && (
                        <p className="text-[10px] text-slate-600">
                            {otherCount} run(s) have an unrecognized status and are included in the neutral segment.
                        </p>
                    )}

                    {totalRuns > visibleCount && (
                        <p className="text-[10px] leading-5 text-slate-600">
                            This chart summarizes the {visibleCount} records currently loaded by the training history API, not all {totalRuns} stored experiments.
                        </p>
                    )}
                </div>
            )}
        </ChartPanel>
    );
}

export default function TrainingAnalyticsCharts({ results }: ResultsProps) {
    return (
        <section className="space-y-4">
            <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-300">
                    Visual analytics
                </p>
                <h4 className="mt-1 text-lg font-semibold text-white">
                    Experiment performance
                </h4>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                    Inspect candidate consistency and compare the selected model's validation and final test results.
                </p>
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
                <CandidateComparisonChart results={results} />
                <ValidationTestChart results={results} />
            </div>
        </section>
    );
}
