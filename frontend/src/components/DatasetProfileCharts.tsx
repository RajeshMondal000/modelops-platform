import { useMemo, useState } from "react";
import type { ReactNode } from "react";

import type {
    ColumnProfile,
    DatasetProfile,
} from "../services/datasets";

interface Props {
    profile: DatasetProfile;
}

interface DonutSegment {
    label: string;
    value: number;
    color: string;
}

interface DonutArc extends DonutSegment {
    length: number;
    offset: number;
}

const TYPE_COLORS: Record<string, string> = {
    integer: "#818cf8",
    float: "#a78bfa",
    categorical: "#22d3ee",
    boolean: "#34d399",
    datetime: "#fbbf24",
    text: "#94a3b8",
    empty: "#fb7185",
};

function formatNumber(value: number): string {
    return value.toLocaleString(undefined, {
        maximumFractionDigits: 3,
    });
}

function clamp(value: number, minimum: number, maximum: number): number {
    return Math.min(maximum, Math.max(minimum, value));
}

function ChartPanel({
    title,
    description,
    children,
}: {
    title: string;
    description: string;
    children: ReactNode;
}) {
    return (
        <section className="min-w-0 rounded-2xl border border-white/[0.07] bg-[#0d1420] p-5 sm:p-6">
            <div className="mb-5">
                <h4 className="text-sm font-semibold text-slate-100">
                    {title}
                </h4>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                    {description}
                </p>
            </div>

            {children}
        </section>
    );
}

function DonutChart({
    segments,
    centerValue,
    centerLabel,
}: {
    segments: DonutSegment[];
    centerValue: string;
    centerLabel: string;
}) {
    const total = segments.reduce(
        (sum, segment) => sum + segment.value,
        0,
    );

    const radius = 43;
    const circumference = 2 * Math.PI * radius;
    const arcs = segments
        .filter((segment) => segment.value > 0)
        .reduce<{ arcs: DonutArc[]; offset: number }>(
            (result, segment) => {
                const length = total > 0
                    ? circumference * (segment.value / total)
                    : 0;

                return {
                    arcs: [
                        ...result.arcs,
                        { ...segment, length, offset: result.offset },
                    ],
                    offset: result.offset + length,
                };
            },
            { arcs: [], offset: 0 },
        )
        .arcs;

    return (
        <div className="flex min-w-0 flex-col items-center gap-5 sm:flex-row sm:items-center">
            <div className="relative size-36 shrink-0">
                <svg
                    viewBox="0 0 120 120"
                    className="size-full"
                    role="img"
                    aria-label={`${centerValue} ${centerLabel}`}
                >
                    <circle
                        cx="60"
                        cy="60"
                        r={radius}
                        fill="none"
                        stroke="#1e293b"
                        strokeWidth="12"
                    />

                    <g transform="rotate(-90 60 60)">
                        {arcs.map((arc) => (
                            <circle
                                key={arc.label}
                                cx="60"
                                cy="60"
                                r={radius}
                                fill="none"
                                stroke={arc.color}
                                strokeWidth="12"
                                strokeDasharray={`${arc.length} ${circumference - arc.length}`}
                                strokeDashoffset={-arc.offset}
                            />
                        ))}
                    </g>
                </svg>

                <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <p className="text-2xl font-bold tracking-tight text-white tabular-nums">
                        {centerValue}
                    </p>
                    <p className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-500">
                        {centerLabel}
                    </p>
                </div>
            </div>

            <div className="grid w-full min-w-0 gap-3">
                {segments.map((segment) => {
                    const percentage = total > 0
                        ? (segment.value / total) * 100
                        : 0;

                    return (
                        <div
                            key={segment.label}
                            className="flex min-w-0 items-center justify-between gap-3"
                        >
                            <div className="flex min-w-0 items-center gap-2.5">
                                <span
                                    className="size-2.5 shrink-0 rounded-sm"
                                    style={{ backgroundColor: segment.color }}
                                />
                                <span className="truncate text-xs text-slate-400">
                                    {segment.label}
                                </span>
                            </div>

                            <div className="shrink-0 text-right">
                                <p className="text-xs font-semibold text-slate-200 tabular-nums">
                                    {segment.value.toLocaleString()}
                                </p>
                                <p className="text-[10px] text-slate-600 tabular-nums">
                                    {percentage.toFixed(1)}%
                                </p>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

function EmptyChartState({
    children,
}: {
    children: ReactNode;
}) {
    return (
        <div className="flex min-h-32 items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-white/[0.015] px-5 py-8 text-center text-xs leading-5 text-slate-500">
            {children}
        </div>
    );
}

function MissingnessChart({
    columns,
}: {
    columns: ColumnProfile[];
}) {
    const missingColumns = useMemo(
        () =>
            columns
                .filter((column) => column.missing_count > 0)
                .sort(
                    (a, b) => b.missing_percentage - a.missing_percentage,
                )
                .slice(0, 8),
        [columns],
    );

    if (missingColumns.length === 0) {
        return (
            <EmptyChartState>
                No missing values were detected in any column. All profiled columns are complete.
            </EmptyChartState>
        );
    }

    return (
        <div className="space-y-4">
            {missingColumns.map((column) => (
                <div key={column.name}>
                    <div className="mb-2 flex items-center justify-between gap-3">
                        <p
                            title={column.name}
                            className="min-w-0 truncate text-xs font-medium text-slate-300"
                        >
                            {column.name}
                        </p>

                        <div className="shrink-0 text-right">
                            <span className="text-xs font-semibold text-amber-300 tabular-nums">
                                {column.missing_percentage.toFixed(1)}%
                            </span>
                            <span className="ml-2 text-[10px] text-slate-600 tabular-nums">
                                {column.missing_count.toLocaleString()} cells
                            </span>
                        </div>
                    </div>

                    <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                            className="h-full rounded-full bg-gradient-to-r from-amber-400 to-rose-400"
                            style={{
                                width: `${clamp(column.missing_percentage, 0, 100)}%`,
                            }}
                        />
                    </div>
                </div>
            ))}

            {columns.filter((column) => column.missing_count > 0).length > 8 && (
                <p className="pt-1 text-[10px] text-slate-600">
                    Showing the 8 columns with the highest missing-value percentages.
                </p>
            )}
        </div>
    );
}

function NumericRangeChart({
    columns,
}: {
    columns: ColumnProfile[];
}) {
    const numericColumns = useMemo(
        () => columns.filter((column) => column.numeric_stats !== null),
        [columns],
    );

    if (numericColumns.length === 0) {
        return (
            <EmptyChartState>
                No numeric columns were detected. Numeric range visualizations will appear when the dataset contains integer or float features.
            </EmptyChartState>
        );
    }

    const visibleColumns = numericColumns.slice(0, 7);

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[10px] text-slate-500">
                <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-cyan-300" />
                    Median
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-violet-400" />
                    Mean
                </span>
                <span className="text-slate-600">
                    Each feature uses its own min–max scale.
                </span>
            </div>

            {visibleColumns.map((column) => {
                const stats = column.numeric_stats;

                if (!stats) return null;

                const range = stats.maximum - stats.minimum;
                const medianPosition = range === 0
                    ? 50
                    : clamp(
                        ((stats.median - stats.minimum) / range) * 100,
                        0,
                        100,
                    );
                const meanPosition = range === 0
                    ? 50
                    : clamp(
                        ((stats.mean - stats.minimum) / range) * 100,
                        0,
                        100,
                    );

                return (
                    <div key={column.name}>
                        <div className="flex items-center justify-between gap-3">
                            <p
                                title={column.name}
                                className="min-w-0 truncate text-xs font-medium text-slate-300"
                            >
                                {column.name}
                            </p>
                            <span className="shrink-0 text-[10px] text-slate-500">
                                {column.inferred_type}
                                {stats.median_is_approximate ? " · estimated median" : ""}
                            </span>
                        </div>

                        <div className="relative mt-3 h-3 rounded-full bg-slate-800/90">
                            <div className="absolute inset-0 rounded-full bg-gradient-to-r from-indigo-500/25 via-indigo-400/50 to-cyan-400/25" />

                            <span
                                className="absolute top-1/2 h-4 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-200 shadow-[0_0_8px_rgba(103,232,249,0.55)]"
                                style={{ left: `${medianPosition}%` }}
                            />

                            <span
                                className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#0d1420] bg-violet-400 shadow-[0_0_8px_rgba(167,139,250,0.6)]"
                                style={{ left: `${meanPosition}%` }}
                            />
                        </div>

                        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-slate-600 sm:grid-cols-4">
                            <span>Min <strong className="font-medium text-slate-400">{formatNumber(stats.minimum)}</strong></span>
                            <span>Median <strong className="font-medium text-slate-400">{formatNumber(stats.median)}</strong></span>
                            <span>Mean <strong className="font-medium text-slate-400">{formatNumber(stats.mean)}</strong></span>
                            <span className="sm:text-right">Max <strong className="font-medium text-slate-400">{formatNumber(stats.maximum)}</strong></span>
                        </div>
                    </div>
                );
            })}

            {numericColumns.length > visibleColumns.length && (
                <p className="text-[10px] text-slate-600">
                    Showing {visibleColumns.length} of {numericColumns.length} numeric columns.
                </p>
            )}
        </div>
    );
}

function CategoryFrequencyChart({
    columns,
}: {
    columns: ColumnProfile[];
}) {
    const categoricalColumns = useMemo(
        () => columns.filter((column) => column.top_values.length > 0),
        [columns],
    );

    const [selectedColumnName, setSelectedColumnName] = useState("");

    const selectedColumn = categoricalColumns.find(
        (column) => column.name === selectedColumnName,
    ) ?? categoricalColumns[0];

    if (!selectedColumn) {
        return (
            <EmptyChartState>
                No top-value summaries are available. The profiler provides frequency summaries for low-cardinality categorical and boolean columns.
            </EmptyChartState>
        );
    }

    const maximumCount = Math.max(
        1,
        ...selectedColumn.top_values.map((item) => item.count),
    );

    return (
        <div className="space-y-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <p className="text-xs font-medium text-slate-300">
                        Most frequent values
                    </p>
                    <p className="mt-1 text-[10px] text-slate-600">
                        Up to five values returned by the dataset profiler.
                    </p>
                </div>

                <select
                    aria-label="Choose categorical column"
                    value={selectedColumn.name}
                    onChange={(event) => setSelectedColumnName(event.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-[#080d16] px-3 py-2 text-xs text-slate-200 outline-none transition focus:border-indigo-400/40 sm:max-w-xs"
                >
                    {categoricalColumns.map((column) => (
                        <option key={column.name} value={column.name}>
                            {column.name}
                        </option>
                    ))}
                </select>
            </div>

            <div className="space-y-4">
                {selectedColumn.top_values.map((item, index) => (
                    <div key={`${item.value}-${index}`}>
                        <div className="mb-2 flex items-center justify-between gap-3">
                            <p
                                title={item.value || "(empty value)"}
                                className="min-w-0 truncate text-xs text-slate-300"
                            >
                                <span className="mr-2 text-slate-600">
                                    {String(index + 1).padStart(2, "0")}
                                </span>
                                {item.value || "(empty value)"}
                            </p>

                            <span className="shrink-0 text-xs font-semibold text-slate-400 tabular-nums">
                                {item.count.toLocaleString()}
                            </span>
                        </div>

                        <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400"
                                style={{
                                    width: `${(item.count / maximumCount) * 100}%`,
                                }}
                            />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

export default function DatasetProfileCharts({ profile }: Props) {
    const totalCells = Math.max(0, profile.total_cells);
    const missingCells = clamp(profile.missing_cells, 0, totalCells);
    const presentCells = Math.max(0, totalCells - missingCells);
    const missingPercentage = totalCells > 0
        ? (missingCells / totalCells) * 100
        : 0;
    const completenessPercentage = 100 - missingPercentage;

    const typeSegments = useMemo(() => {
        const counts = new Map<string, number>();

        profile.columns.forEach((column) => {
            const type = column.inferred_type.toLowerCase();
            counts.set(type, (counts.get(type) ?? 0) + 1);
        });

        return Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .map(([type, value]) => ({
                label: type.charAt(0).toUpperCase() + type.slice(1),
                value,
                color: TYPE_COLORS[type] ?? "#64748b",
            }));
    }, [profile.columns]);

    const completenessSegments: DonutSegment[] = [
        {
            label: "Present cells",
            value: presentCells,
            color: "#34d399",
        },
        {
            label: "Missing cells",
            value: missingCells,
            color: "#fb7185",
        },
    ];

    return (
        <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-300">
                        Visual analysis
                    </p>
                    <h4 className="mt-1 text-lg font-semibold text-white">
                        Dataset visual profile
                    </h4>
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                        A visual summary of completeness, feature types, missingness and feature statistics.
                    </p>
                </div>

                <span className="rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-1.5 text-[10px] text-slate-500">
                    {profile.column_count.toLocaleString()} profiled columns
                </span>
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
                <ChartPanel
                    title="Data completeness"
                    description="Share of populated and missing cells across the entire dataset."
                >
                    {totalCells > 0 ? (
                        <DonutChart
                            segments={completenessSegments}
                            centerValue={`${completenessPercentage.toFixed(1)}%`}
                            centerLabel="complete"
                        />
                    ) : (
                        <EmptyChartState>
                            No data cells are available to calculate completeness.
                        </EmptyChartState>
                    )}
                </ChartPanel>

                <ChartPanel
                    title="Column-type distribution"
                    description="How the dataset's columns are classified by the profiler."
                >
                    {profile.column_count > 0 ? (
                        <DonutChart
                            segments={typeSegments}
                            centerValue={profile.column_count.toLocaleString()}
                            centerLabel="columns"
                        />
                    ) : (
                        <EmptyChartState>
                            No columns are available for type classification.
                        </EmptyChartState>
                    )}
                </ChartPanel>
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
                <ChartPanel
                    title="Missing values by column"
                    description="Columns with the highest missing-value percentages, ranked from highest to lowest."
                >
                    <MissingnessChart columns={profile.columns} />
                </ChartPanel>

                <ChartPanel
                    title="Numeric feature ranges"
                    description="Minimum-to-maximum range for each numeric feature, with mean and median markers."
                >
                    <NumericRangeChart columns={profile.columns} />
                </ChartPanel>
            </div>

            <ChartPanel
                title="Categorical value distribution"
                description="Explore the most frequent values in categorical and boolean features."
            >
                <CategoryFrequencyChart columns={profile.columns} />
            </ChartPanel>
        </section>
    );
}
