import type { ReactNode } from "react";

interface ChartPanelProps {
    eyebrow?: string;
    title: string;
    description: string;
    action?: ReactNode;
    children: ReactNode;
}

function ChartPanel({
    eyebrow = "SAMPLE ANALYTICS",
    title,
    description,
    action,
    children,
}: ChartPanelProps) {
    return (
        <section className="min-w-0 rounded-2xl border border-white/[0.07] bg-[#0d1420] p-5 sm:p-6">
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-300">
                        {eyebrow}
                    </p>
                    <h4 className="mt-1 text-sm font-semibold text-slate-100">{title}</h4>
                    <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">{description}</p>
                </div>
                {action ?? <SampleTag />}
            </div>
            {children}
        </section>
    );
}

function SampleTag() {
    return (
        <span className="shrink-0 rounded-md border border-indigo-400/15 bg-indigo-400/[0.06] px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-indigo-300">
            Illustrative data
        </span>
    );
}

function MetricTile({
    label,
    value,
    note,
}: {
    label: string;
    value: string;
    note: string;
}) {
    return (
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
            <p className="text-[10px] text-slate-500">{label}</p>
            <p className="mt-1.5 text-xl font-bold tabular-nums text-white">{value}</p>
            <p className="mt-1 text-[10px] text-slate-600">{note}</p>
        </div>
    );
}

function HorizontalBars({
    items,
    max = 100,
    suffix = "%",
}: {
    items: { label: string; value: number; color: string; display?: string }[];
    max?: number;
    suffix?: string;
}) {
    return (
        <div className="space-y-4">
            {items.map((item) => (
                <div key={item.label}>
                    <div className="mb-2 flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-xs font-medium text-slate-300">{item.label}</span>
                        <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-200">
                            {item.display ?? `${item.value.toFixed(1)}${suffix}`}
                        </span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                            className="h-full rounded-full transition-[width] duration-500"
                            style={{
                                width: `${Math.min(100, Math.max(0, (item.value / max) * 100))}%`,
                                backgroundColor: item.color,
                            }}
                        />
                    </div>
                </div>
            ))}
        </div>
    );
}

function StackedBar({
    segments,
}: {
    segments: { label: string; value: number; color: string }[];
}) {
    const total = segments.reduce((sum, item) => sum + item.value, 0);
    return (
        <div className="space-y-3">
            <div className="flex h-3 overflow-hidden rounded-full bg-white/[0.06]">
                {segments.map((segment) => (
                    <div
                        key={segment.label}
                        title={`${segment.label}: ${segment.value}`}
                        style={{
                            width: total > 0 ? `${(segment.value / total) * 100}%` : "0%",
                            backgroundColor: segment.color,
                        }}
                    />
                ))}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
                {segments.map((segment) => (
                    <div key={segment.label} className="flex items-center gap-2">
                        <span className="size-2 rounded-sm" style={{ backgroundColor: segment.color }} />
                        <span className="text-[10px] text-slate-500">{segment.label}</span>
                        <span className="text-[10px] font-semibold tabular-nums text-slate-300">{segment.value}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}

function TrendChart({
    points,
    maxValue = 1,
    format = "decimal",
}: {
    points: { label: string; value: number }[];
    maxValue?: number;
    format?: "decimal" | "percent";
}) {
    const width = 680;
    const height = 210;
    const left = 38;
    const right = 18;
    const top = 14;
    const bottom = 30;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const safeMax = Math.max(maxValue, 0.0001);
    const coordinates = points.map((point, index) => ({
        ...point,
        x: points.length === 1
            ? left + plotWidth / 2
            : left + (index / (points.length - 1)) * plotWidth,
        y: top + (1 - Math.max(0, Math.min(point.value, safeMax)) / safeMax) * plotHeight,
    }));
    const path = coordinates.map((point, index) =>
        `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`,
    ).join(" ");
    const area = coordinates.length > 1
        ? `${path} L${coordinates[coordinates.length - 1].x},${top + plotHeight} L${coordinates[0].x},${top + plotHeight} Z`
        : "";

    return (
        <div className="rounded-xl border border-white/[0.04] bg-[#080d16] p-2 sm:p-3">
            <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Illustrative trend chart">
                {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                    const y = top + (1 - ratio) * plotHeight;
                    const tick = ratio * safeMax;
                    const label = format === "percent"
                        ? `${Math.round(tick * 100)}%`
                        : tick.toFixed(2);
                    return (
                        <g key={ratio}>
                            <line x1={left} x2={width - right} y1={y} y2={y} stroke="#334155" strokeDasharray="2 5" strokeOpacity="0.5" />
                            <text x={left - 8} y={y + 3} fill="#64748b" fontSize="9" textAnchor="end">{label}</text>
                        </g>
                    );
                })}
                {area && <path d={area} fill="#818cf8" opacity="0.10" />}
                {coordinates.length > 1 && <path d={path} fill="none" stroke="#818cf8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
                {coordinates.map((point) => (
                    <g key={point.label}>
                        <circle cx={point.x} cy={point.y} r="4.5" fill="#a5b4fc" stroke="#080d16" strokeWidth="2" />
                        <title>{`${point.label}: ${format === "percent" ? `${(point.value * 100).toFixed(1)}%` : point.value.toFixed(3)}`}</title>
                    </g>
                ))}
                {coordinates.map((point, index) => (
                    (index === 0 || index === coordinates.length - 1 || index % 2 === 0) ? (
                        <text key={`label-${point.label}`} x={point.x} y={height - 8} fill="#64748b" fontSize="9" textAnchor="middle">{point.label}</text>
                    ) : null
                ))}
            </svg>
        </div>
    );
}

function VerticalBars({
    items,
    max = 100,
    suffix = "%",
}: {
    items: { label: string; value: number; color: string }[];
    max?: number;
    suffix?: string;
}) {
    return (
        <div className="flex h-44 items-end gap-2 sm:gap-3">
            {items.map((item) => (
                <div key={item.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
                    <span className="text-[9px] font-semibold tabular-nums text-slate-400">
                        {item.value.toFixed(1)}{suffix}
                    </span>
                    <div className="flex h-32 w-full items-end overflow-hidden rounded-t-md bg-white/[0.035]">
                        <div
                            className="w-full rounded-t-md"
                            style={{
                                height: `${Math.min(100, Math.max(2, (item.value / max) * 100))}%`,
                                backgroundColor: item.color,
                            }}
                        />
                    </div>
                    <span className="max-w-full truncate text-center text-[9px] text-slate-500">{item.label}</span>
                </div>
            ))}
        </div>
    );
}

export function PreviewOverviewCharts() {
    return (
        <div className="grid gap-5 xl:grid-cols-2">
            <ChartPanel
                eyebrow="LIFECYCLE SNAPSHOT"
                title="Assets across the ML workflow"
                description="Illustrative inventory counts for the sample ModelOps workspace. These values are object counts, not conversion rates."
            >
                <HorizontalBars
                    max={8}
                    suffix=""
                    items={[
                        { label: "Datasets", value: 3, color: "#22d3ee", display: "3" },
                        { label: "Preprocessing runs", value: 5, color: "#818cf8", display: "5" },
                        { label: "Training experiments", value: 8, color: "#a78bfa", display: "8" },
                        { label: "Registered model versions", value: 3, color: "#34d399", display: "3" },
                        { label: "Deployments", value: 2, color: "#fbbf24", display: "2" },
                    ]}
                />
            </ChartPanel>

            <ChartPanel
                eyebrow="WORKSPACE HEALTH"
                title="Current sample status"
                description="Status breakdown across example training experiments and model deployments."
            >
                <div className="space-y-6">
                    <div>
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <p className="text-xs font-semibold text-slate-300">Training experiments</p>
                            <span className="text-[10px] text-slate-600">8 total</span>
                        </div>
                        <StackedBar segments={[
                            { label: "Completed", value: 6, color: "#34d399" },
                            { label: "Archived", value: 2, color: "#64748b" },
                        ]} />
                    </div>
                    <div>
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <p className="text-xs font-semibold text-slate-300">Deployments</p>
                            <span className="text-[10px] text-slate-600">2 total</span>
                        </div>
                        <StackedBar segments={[
                            { label: "Running", value: 1, color: "#34d399" },
                            { label: "Stopped", value: 1, color: "#64748b" },
                        ]} />
                    </div>
                    <p className="text-[10px] leading-5 text-slate-600">
                        Preview records are fictional. Statuses are examples, not live workspace health checks.
                    </p>
                </div>
            </ChartPanel>
        </div>
    );
}

export function PreviewDatasetCharts() {
    return (
        <div className="grid gap-5 xl:grid-cols-2">
            <ChartPanel
                eyebrow="DATASET PROFILE"
                title="Column type composition"
                description="Illustrative profile for customer_churn_sample.csv with 21 columns."
            >
                <div className="space-y-4">
                    <StackedBar segments={[
                        { label: "Numeric", value: 8, color: "#22d3ee" },
                        { label: "Categorical", value: 9, color: "#818cf8" },
                        { label: "Boolean", value: 2, color: "#34d399" },
                        { label: "Text / ID", value: 2, color: "#fbbf24" },
                    ]} />
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <MetricTile label="Numeric" value="8" note="38.1% of columns" />
                        <MetricTile label="Categorical" value="9" note="42.9% of columns" />
                        <MetricTile label="Boolean" value="2" note="9.5% of columns" />
                        <MetricTile label="Text / ID" value="2" note="9.5% of columns" />
                    </div>
                </div>
            </ChartPanel>

            <ChartPanel
                eyebrow="DATA QUALITY"
                title="Missing-value distribution"
                description="Example missingness percentages for selected dataset columns."
            >
                <div className="mb-4 grid grid-cols-2 gap-2">
                    <MetricTile label="Overall completeness" value="99.3%" note="Across sample cells" />
                    <MetricTile label="Affected columns" value="4 / 21" note="At least one missing value" />
                </div>
                <HorizontalBars
                    max={15}
                    items={[
                        { label: "TotalCharges", value: 11.0, color: "#fb7185" },
                        { label: "PaymentMethod", value: 2.4, color: "#fbbf24" },
                        { label: "OnlineSecurity", value: 1.1, color: "#fbbf24" },
                        { label: "TechSupport", value: 0.8, color: "#fbbf24" },
                    ]}
                />
            </ChartPanel>

            <ChartPanel
                eyebrow="FEATURE DISTRIBUTION"
                title="Customer tenure distribution"
                description="Illustrative distribution across tenure intervals for the sample churn dataset."
            >
                <VerticalBars
                    max={30}
                    items={[
                        { label: "0–12 mo", value: 28, color: "#22d3ee" },
                        { label: "13–24 mo", value: 17, color: "#818cf8" },
                        { label: "25–36 mo", value: 15, color: "#818cf8" },
                        { label: "37–48 mo", value: 17, color: "#a78bfa" },
                        { label: "49–72 mo", value: 23, color: "#34d399" },
                    ]}
                />
            </ChartPanel>

            <ChartPanel
                eyebrow="TARGET BALANCE"
                title="Churn class distribution"
                description="A sample target breakdown to demonstrate how class imbalance can be inspected before training."
            >
                <div className="space-y-5">
                    <StackedBar segments={[
                        { label: "No churn", value: 73.5, color: "#34d399" },
                        { label: "Churn", value: 26.5, color: "#fb7185" },
                    ]} />
                    <div className="grid grid-cols-2 gap-2">
                        <MetricTile label="No churn" value="73.5%" note="Majority class" />
                        <MetricTile label="Churn" value="26.5%" note="Minority class" />
                    </div>
                    <p className="text-[10px] leading-5 text-slate-600">
                        The class distribution is synthetic and intended to demonstrate target inspection, not a claim about a real uploaded file.
                    </p>
                </div>
            </ChartPanel>
        </div>
    );
}

export function PreviewTrainingCharts() {
    return (
        <div className="grid gap-5 xl:grid-cols-2">
            <ChartPanel
                eyebrow="EXPERIMENT HISTORY"
                title="F1 score across recent experiments"
                description="Illustrative scores for six sample runs, showing how model quality improved during experimentation."
            >
                <div className="mb-4 grid grid-cols-3 gap-2">
                    <MetricTile label="Best score" value="0.884" note="Random Forest" />
                    <MetricTile label="Mean score" value="0.852" note="Six runs" />
                    <MetricTile label="Improvement" value="+7.2 pp" note="First to latest" />
                </div>
                <TrendChart
                    maxValue={1}
                    points={[
                        { label: "Run 01", value: 0.812 },
                        { label: "Run 02", value: 0.834 },
                        { label: "Run 03", value: 0.846 },
                        { label: "Run 04", value: 0.862 },
                        { label: "Run 05", value: 0.872 },
                        { label: "Run 06", value: 0.884 },
                    ]}
                />
            </ChartPanel>

            <ChartPanel
                eyebrow="CROSS-VALIDATION"
                title="Candidate model fold scores"
                description="Illustrative F1 scores across three validation folds. Smaller fold variation indicates more consistent results."
            >
                <div className="space-y-5">
                    {[
                        { name: "Random Forest", values: [0.872, 0.891, 0.889], color: "#34d399" },
                        { name: "Decision Tree", values: [0.832, 0.854, 0.852], color: "#818cf8" },
                        { name: "Logistic Regression", values: [0.815, 0.821, 0.827], color: "#a78bfa" },
                    ].map((model) => (
                        <div key={model.name}>
                            <div className="mb-2 flex items-center justify-between gap-3">
                                <span className="text-xs font-medium text-slate-300">{model.name}</span>
                                <span className="text-[10px] tabular-nums text-slate-500">
                                    Mean {(model.values.reduce((sum, value) => sum + value, 0) / model.values.length).toFixed(3)}
                                </span>
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                                {model.values.map((value, index) => (
                                    <div key={index} className="rounded-lg border border-white/[0.05] bg-white/[0.02] p-2">
                                        <p className="text-[9px] text-slate-600">Fold {index + 1}</p>
                                        <p className="mt-1 text-xs font-semibold tabular-nums text-slate-200">{value.toFixed(3)}</p>
                                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                                            <div className="h-full rounded-full" style={{ width: `${value * 100}%`, backgroundColor: model.color }} />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            </ChartPanel>

            <ChartPanel
                eyebrow="EXPERIMENT STATUS"
                title="Training run distribution"
                description="Example status mix across the eight sample experiment records."
            >
                <StackedBar segments={[
                    { label: "Completed", value: 6, color: "#34d399" },
                    { label: "Archived", value: 2, color: "#64748b" },
                ]} />
                <div className="mt-5 grid grid-cols-2 gap-2">
                    <MetricTile label="Completed" value="6" note="75% of records" />
                    <MetricTile label="Archived" value="2" note="25% of records" />
                </div>
            </ChartPanel>

            <ChartPanel
                eyebrow="DATA SPLIT"
                title="Training and test allocation"
                description="Illustrative 80/20 split used by the sample experiment configuration."
            >
                <div className="space-y-4">
                    <StackedBar segments={[
                        { label: "Training set", value: 80, color: "#818cf8" },
                        { label: "Test set", value: 20, color: "#22d3ee" },
                    ]} />
                    <div className="grid grid-cols-2 gap-2">
                        <MetricTile label="Training" value="80%" note="Model fitting and CV" />
                        <MetricTile label="Test" value="20%" note="Final held-out evaluation" />
                    </div>
                </div>
            </ChartPanel>
        </div>
    );
}

export function PreviewRegistryCharts() {
    return (
        <div className="grid gap-5 xl:grid-cols-2">
            <ChartPanel
                eyebrow="MODEL PERFORMANCE"
                title="Registered model comparison"
                description="Illustrative accuracy comparison using the sample registered model records."
            >
                <HorizontalBars
                    max={100}
                    items={[
                        { label: "customer-churn-classifier · v2", value: 88.4, color: "#34d399" },
                        { label: "titanic-survival-classifier · v1", value: 84.7, color: "#818cf8" },
                    ]}
                />
                <p className="mt-5 text-[10px] leading-5 text-slate-600">
                    Accuracy values are demonstration metrics associated with these sample model versions.
                </p>
            </ChartPanel>

            <ChartPanel
                eyebrow="VERSION INVENTORY"
                title="Model version lifecycle"
                description="Example status distribution across three registered model versions."
            >
                <div className="space-y-5">
                    <StackedBar segments={[
                        { label: "Ready", value: 2, color: "#34d399" },
                        { label: "Archived", value: 1, color: "#64748b" },
                    ]} />
                    <div className="grid grid-cols-3 gap-2">
                        <MetricTile label="Models" value="2" note="Registered names" />
                        <MetricTile label="Versions" value="3" note="Total versions" />
                        <MetricTile label="Ready" value="2" note="Deployment eligible" />
                    </div>
                </div>
            </ChartPanel>

            <ChartPanel
                eyebrow="VERSION COMPARISON"
                title="Customer churn model progression"
                description="Illustrative validation accuracy across versions of the churn classifier."
            >
                <TrendChart
                    maxValue={1}
                    points={[
                        { label: "v1", value: 0.861 },
                        { label: "v2", value: 0.884 },
                    ]}
                />
                <div className="mt-3 flex items-center justify-between text-[10px] text-slate-500">
                    <span>Version 1 → Version 2</span>
                    <span className="font-semibold text-emerald-300">+2.3 percentage points</span>
                </div>
            </ChartPanel>

            <ChartPanel
                eyebrow="MODEL CATALOGUE"
                title="Framework distribution"
                description="Illustrative framework mix across the registered model catalogue."
            >
                <StackedBar segments={[
                    { label: "Scikit-learn", value: 2, color: "#818cf8" },
                    { label: "Other frameworks", value: 0, color: "#22d3ee" },
                ]} />
                <p className="mt-4 text-[10px] leading-5 text-slate-600">
                    Both sample models use Scikit-learn. This panel is included to show where framework diversity analytics can appear as the catalogue grows.
                </p>
            </ChartPanel>
        </div>
    );
}

export function PreviewMonitoringCharts() {
    return (
        <div className="grid gap-5 xl:grid-cols-2">
            <ChartPanel
                eyebrow="DRIFT HISTORY"
                title="Overall drift-share trend"
                description="Synthetic historical drift shares aligned with the example monitoring history shown above."
            >
                <div className="mb-4 grid grid-cols-3 gap-2">
                    <MetricTile label="Latest" value="11.1%" note="Current sample" />
                    <MetricTile label="Peak" value="11.1%" note="Shown period" />
                    <MetricTile label="Analyses" value="3" note="Sample reports" />
                </div>
                <TrendChart
                    maxValue={0.2}
                    format="percent"
                    points={[
                        { label: "30 Nov", value: 0 },
                        { label: "01 Dec", value: 0.056 },
                        { label: "02 Dec", value: 0.111 },
                    ]}
                />
            </ChartPanel>

            <ChartPanel
                eyebrow="FEATURE DRIFT"
                title="Population Stability Index"
                description="The sample PSI values from the feature-level monitoring panel, shown against an illustrative 0.10 reference line."
            >
                <div className="space-y-4">
                    {[
                        { name: "InternetService", value: 0.32, color: "#fb7185" },
                        { name: "MonthlyCharges", value: 0.24, color: "#fbbf24" },
                        { name: "TotalCharges", value: 0.19, color: "#fbbf24" },
                        { name: "Tenure", value: 0.08, color: "#34d399" },
                        { name: "Contract", value: 0.04, color: "#34d399" },
                    ].map((feature) => (
                        <div key={feature.name}>
                            <div className="mb-1.5 flex items-center justify-between gap-3">
                                <span className="text-xs text-slate-300">{feature.name}</span>
                                <span className="text-xs font-semibold tabular-nums text-slate-300">{feature.value.toFixed(2)}</span>
                            </div>
                            <div className="relative h-2 overflow-hidden rounded-full bg-white/[0.06]">
                                <div className="h-full rounded-full" style={{ width: `${(feature.value / 0.4) * 100}%`, backgroundColor: feature.color }} />
                                <span className="absolute inset-y-0 border-l border-dashed border-white/80" style={{ left: "25%" }} />
                            </div>
                        </div>
                    ))}
                    <div className="flex items-center gap-2 text-[10px] text-slate-600">
                        <span className="h-0 w-5 border-t border-dashed border-white/80" />
                        Illustrative PSI reference threshold: 0.10
                    </div>
                </div>
            </ChartPanel>

            <ChartPanel
                eyebrow="PREDICTION DISTRIBUTION"
                title="Example prediction confidence"
                description="Synthetic distribution of 1,200 prediction confidence scores for the preview model."
            >
                <VerticalBars
                    max={30}
                    items={[
                        { label: "0–0.2", value: 18, color: "#64748b" },
                        { label: "0.2–0.4", value: 22, color: "#818cf8" },
                        { label: "0.4–0.6", value: 17, color: "#a78bfa" },
                        { label: "0.6–0.8", value: 24, color: "#22d3ee" },
                        { label: "0.8–1.0", value: 19, color: "#34d399" },
                    ]}
                />
                <p className="mt-4 text-[10px] text-slate-600">Score bins shown as percentage of sample predictions.</p>
            </ChartPanel>

            <ChartPanel
                eyebrow="TELEMETRY COVERAGE"
                title="Inference activity snapshot"
                description="Example telemetry coverage for the selected model version."
            >
                <div className="grid grid-cols-2 gap-2">
                    <MetricTile label="Inference batches" value="84" note="Recorded sample batches" />
                    <MetricTile label="Prediction records" value="1,200" note="Sample input rows" />
                    <MetricTile label="Reference rows" value="7,043" note="Baseline dataset" />
                    <MetricTile label="Current rows" value="1,200" note="Evaluation window" />
                </div>
                <p className="mt-4 text-[10px] leading-5 text-slate-600">
                    These are independent fictional monitoring examples. Preview mode does not collect or query inference telemetry.
                </p>
            </ChartPanel>
        </div>
    );
}
