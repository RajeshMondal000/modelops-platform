import { useMemo } from "react";
import type { ReactNode } from "react";

import type { MonitoringReport } from "../services/monitoring";
import type { InferenceTelemetrySummary } from "../services/telemetry";

interface Props {
    reports: MonitoringReport[];
    activeReport: MonitoringReport | null;
    telemetrySummary: InferenceTelemetrySummary | null;
}

interface TrendPoint {
    report: MonitoringReport;
    x: number;
    y: number;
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
                    <h4 className="mt-1 text-sm font-semibold text-slate-100">{title}</h4>
                    <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">{description}</p>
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

function formatDate(value: string, withTime = false): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleString(undefined, withTime
        ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }
        : { month: "short", day: "numeric" });
}

function DriftShareTrend({ reports }: { reports: MonitoringReport[] }) {
    const sortedReports = useMemo(
        () => [...reports]
            .filter((report) => Number.isFinite(new Date(report.generated_at).getTime()))
            .sort((a, b) => new Date(a.generated_at).getTime() - new Date(b.generated_at).getTime()),
        [reports],
    );

    const chart = useMemo(() => {
        const width = 760;
        const height = 230;
        const left = 44;
        const right = 18;
        const top = 16;
        const bottom = 28;
        const plotWidth = width - left - right;
        const plotHeight = height - top - bottom;
        const points: TrendPoint[] = sortedReports.map((report, index) => {
            const x = sortedReports.length === 1
                ? left + plotWidth / 2
                : left + (index / (sortedReports.length - 1)) * plotWidth;
            const share = Math.min(1, Math.max(0, report.drift_share));
            const y = top + (1 - share) * plotHeight;
            return { report, x, y };
        });
        return { width, height, left, right, top, bottom, plotWidth, plotHeight, points };
    }, [sortedReports]);

    const path = chart.points.map((point, index) =>
        `${index === 0 ? "M" : "L"}${point.x.toFixed(2)},${point.y.toFixed(2)}`,
    ).join(" ");
    const thresholdY = chart.top + (1 - 0.5) * chart.plotHeight;
    const latest = sortedReports[sortedReports.length - 1];
    const maximum = Math.max(0, ...sortedReports.map((report) => report.drift_share));
    const average = sortedReports.length > 0
        ? sortedReports.reduce((sum, report) => sum + report.drift_share, 0) / sortedReports.length
        : 0;

    return (
        <ChartPanel
            eyebrow="HISTORICAL DRIFT"
            title="Drift-share trend"
            description="Overall share of features exceeding their individual drift thresholds in each saved analysis. The dashed line marks the 50% overall drift threshold."
            action={(
                <span className="rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-1.5 text-[10px] text-slate-500">
                    {sortedReports.length} saved analyses
                </span>
            )}
        >
            {sortedReports.length === 0 ? (
                <EmptyState>No historical reports are available for this model version yet. Run a drift analysis to begin tracking changes over time.</EmptyState>
            ) : (
                <div className="space-y-4">
                    <div className="grid grid-cols-3 gap-2 sm:gap-3">
                        <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-3">
                            <p className="text-[10px] text-slate-500">Latest drift share</p>
                            <p className={`mt-1.5 text-lg font-bold tabular-nums ${latest && latest.drift_detected ? "text-red-300" : "text-emerald-300"}`}>
                                {((latest?.drift_share ?? 0) * 100).toFixed(1)}%
                            </p>
                        </div>
                        <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-3">
                            <p className="text-[10px] text-slate-500">Average drift share</p>
                            <p className="mt-1.5 text-lg font-bold tabular-nums text-slate-100">
                                {(average * 100).toFixed(1)}%
                            </p>
                        </div>
                        <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-3">
                            <p className="text-[10px] text-slate-500">Peak drift share</p>
                            <p className="mt-1.5 text-lg font-bold tabular-nums text-slate-100">
                                {(maximum * 100).toFixed(1)}%
                            </p>
                        </div>
                    </div>

                    <div className="overflow-hidden rounded-xl border border-white/[0.04] bg-[#080d16] p-2 sm:p-3">
                        <svg viewBox={`0 0 ${chart.width} ${chart.height}`} className="h-auto w-full" role="img" aria-label="Historical drift share line chart">
                            {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
                                const y = chart.top + (1 - tick) * chart.plotHeight;
                                return (
                                    <g key={tick}>
                                        <line x1={chart.left} x2={chart.width - chart.right} y1={y} y2={y} stroke={tick === 0.5 ? "#fbbf24" : "#334155"} strokeDasharray={tick === 0.5 ? "6 5" : "2 5"} strokeOpacity={tick === 0.5 ? 0.75 : 0.48} />
                                        <text x={chart.left - 9} y={y + 3.5} fill="#64748b" fontSize="10" textAnchor="end">{Math.round(tick * 100)}%</text>
                                    </g>
                                );
                            })}
                            <line x1={chart.left} x2={chart.width - chart.right} y1={thresholdY} y2={thresholdY} stroke="#fbbf24" strokeDasharray="6 5" strokeOpacity="0.85" />
                            {chart.points.length > 1 && (
                                <path d={path} fill="none" stroke="#818cf8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                            )}
                            {chart.points.map((point) => (
                                <g key={point.report.id}>
                                    <circle cx={point.x} cy={point.y} r="5" fill={point.report.drift_detected ? "#fb7185" : "#34d399"} stroke="#080d16" strokeWidth="2" />
                                    <title>{`${formatDate(point.report.generated_at, true)} · ${(point.report.drift_share * 100).toFixed(2)}% drift share · ${point.report.drifted_columns_count}/${point.report.total_columns} drifted features`}</title>
                                </g>
                            ))}
                            {chart.points.length > 0 && (
                                <>
                                    <text x={chart.left} y={chart.height - 7} fill="#64748b" fontSize="10" textAnchor="start">{formatDate(sortedReports[0].generated_at)}</text>
                                    {chart.points.length > 1 && <text x={chart.width - chart.right} y={chart.height - 7} fill="#64748b" fontSize="10" textAnchor="end">{formatDate(sortedReports[sortedReports.length - 1].generated_at)}</text>}
                                </>
                            )}
                        </svg>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[10px] text-slate-500">
                        <span className="flex items-center gap-2"><span className="size-2 rounded-full bg-indigo-400" /> Drift-share trend</span>
                        <span className="flex items-center gap-2"><span className="size-2 rounded-full bg-emerald-400" /> Below threshold</span>
                        <span className="flex items-center gap-2"><span className="size-2 rounded-full bg-rose-400" /> Drift detected</span>
                        <span className="flex items-center gap-2"><span className="h-0 w-5 border-t border-dashed border-amber-400" /> 50% threshold</span>
                    </div>
                </div>
            )}
        </ChartPanel>
    );
}

function FeatureHealthChart({ report }: { report: MonitoringReport | null }) {
    if (!report || report.total_columns <= 0) {
        return (
            <ChartPanel eyebrow="LATEST SELECTED REPORT" title="Feature stability" description="Share of monitored features that exceeded their configured drift thresholds.">
                <EmptyState>Feature-level summary will appear after a report is selected.</EmptyState>
            </ChartPanel>
        );
    }

    const total = Math.max(0, report.total_columns);
    const drifted = Math.min(total, Math.max(0, report.drifted_columns_count));
    const stable = Math.max(0, total - drifted);
    const radius = 43;
    const circumference = 2 * Math.PI * radius;
    const stableLength = circumference * (stable / total);
    const driftLength = circumference * (drifted / total);
    const stablePercent = (stable / total) * 100;

    return (
        <ChartPanel eyebrow="LATEST SELECTED REPORT" title="Feature stability" description="Stable and drifted features for the report currently selected in Monitoring History.">
            <div className="flex flex-col items-center gap-5 sm:flex-row sm:justify-center">
                <div className="relative size-36 shrink-0">
                    <svg viewBox="0 0 120 120" className="size-full" role="img" aria-label={`${stable} stable features and ${drifted} drifted features`}>
                        <circle cx="60" cy="60" r={radius} fill="none" stroke="#1e293b" strokeWidth="12" />
                        <g transform="rotate(-90 60 60)">
                            {stable > 0 && <circle cx="60" cy="60" r={radius} fill="none" stroke="#34d399" strokeWidth="12" strokeDasharray={`${stableLength} ${circumference - stableLength}`} />}
                            {drifted > 0 && <circle cx="60" cy="60" r={radius} fill="none" stroke="#fb7185" strokeWidth="12" strokeDasharray={`${driftLength} ${circumference - driftLength}`} strokeDashoffset={-stableLength} />}
                        </g>
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <p className="text-2xl font-bold tabular-nums text-white">{stablePercent.toFixed(0)}%</p>
                        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-500">stable</p>
                    </div>
                </div>
                <div className="grid w-full gap-3 sm:max-w-[220px]">
                    <div className="flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2 text-xs text-slate-400"><span className="size-2.5 rounded-sm bg-emerald-400" /> Stable</span>
                        <strong className="text-sm tabular-nums text-slate-200">{stable}</strong>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2 text-xs text-slate-400"><span className="size-2.5 rounded-sm bg-rose-400" /> Drifted</span>
                        <strong className="text-sm tabular-nums text-slate-200">{drifted}</strong>
                    </div>
                    <div className="border-t border-white/[0.06] pt-3 text-[10px] leading-5 text-slate-600">
                        {formatDate(report.generated_at, true)}<br />
                        {report.model_name} · Version {report.model_version}
                    </div>
                </div>
            </div>
        </ChartPanel>
    );
}

function PredictionDriftHistory({ reports }: { reports: MonitoringReport[] }) {
    const chronological = useMemo(
        () => [...reports]
            .filter((report) => Number.isFinite(new Date(report.generated_at).getTime()))
            .sort((a, b) => new Date(a.generated_at).getTime() - new Date(b.generated_at).getTime())
            .slice(-12),
        [reports],
    );
    const predictionDriftCount = chronological.filter((report) => report.prediction_drift_detected).length;
    const featureDriftCount = chronological.filter((report) => report.drift_detected).length;
    const total = chronological.length;

    return (
        <ChartPanel eyebrow="DRIFT SIGNALS" title="Analysis outcomes" description="Compare feature-drift and prediction-drift detections across the most recent saved analyses.">
            {total === 0 ? (
                <EmptyState>No analyses are available to summarize.</EmptyState>
            ) : (
                <div className="space-y-5">
                    <div>
                        <div className="mb-2 flex items-center justify-between gap-3">
                            <span className="text-xs text-slate-400">Feature drift detected</span>
                            <span className="text-xs font-semibold tabular-nums text-slate-200">{featureDriftCount} / {total}</span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
                            <div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-rose-400" style={{ width: `${(featureDriftCount / total) * 100}%` }} />
                        </div>
                    </div>
                    <div>
                        <div className="mb-2 flex items-center justify-between gap-3">
                            <span className="text-xs text-slate-400">Prediction drift detected</span>
                            <span className="text-xs font-semibold tabular-nums text-slate-200">{predictionDriftCount} / {total}</span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
                            <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400" style={{ width: `${(predictionDriftCount / total) * 100}%` }} />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-3">
                            <p className="text-[10px] text-slate-500">Feature drift rate</p>
                            <p className="mt-1.5 text-xl font-bold tabular-nums text-amber-300">{((featureDriftCount / total) * 100).toFixed(1)}%</p>
                        </div>
                        <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-3">
                            <p className="text-[10px] text-slate-500">Prediction drift rate</p>
                            <p className="mt-1.5 text-xl font-bold tabular-nums text-violet-300">{((predictionDriftCount / total) * 100).toFixed(1)}%</p>
                        </div>
                    </div>
                    <p className="text-[10px] leading-5 text-slate-600">Rates are calculated from the {total} most recent reports loaded for this model version.</p>
                </div>
            )}
        </ChartPanel>
    );
}

function DataCoveragePanel({
    report,
    telemetry,
}: {
    report: MonitoringReport | null;
    telemetry: InferenceTelemetrySummary | null;
}) {
    const oldest = telemetry?.oldest_created_at;
    const newest = telemetry?.newest_created_at;
    return (
        <ChartPanel eyebrow="MONITORING COVERAGE" title="Inference data availability" description="Current telemetry volume and the sample sizes used by the selected drift report.">
            <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-4">
                    <p className="text-[10px] text-slate-500">Inference batches</p>
                    <p className="mt-2 text-2xl font-bold tabular-nums text-white">{(telemetry?.batch_count ?? 0).toLocaleString()}</p>
                    <p className="mt-1 text-[10px] text-slate-600">Recorded prediction batches</p>
                </div>
                <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-4">
                    <p className="text-[10px] text-slate-500">Prediction records</p>
                    <p className="mt-2 text-2xl font-bold tabular-nums text-white">{(telemetry?.record_count ?? 0).toLocaleString()}</p>
                    <p className="mt-1 text-[10px] text-slate-600">Rows available for future analysis</p>
                </div>
                <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-4">
                    <p className="text-[10px] text-slate-500">Reference rows</p>
                    <p className="mt-2 text-xl font-bold tabular-nums text-indigo-200">{(report?.reference_rows ?? 0).toLocaleString()}</p>
                    <p className="mt-1 text-[10px] text-slate-600">Baseline sample size</p>
                </div>
                <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-4">
                    <p className="text-[10px] text-slate-500">Current rows</p>
                    <p className="mt-2 text-xl font-bold tabular-nums text-cyan-200">{(report?.current_rows ?? 0).toLocaleString()}</p>
                    <p className="mt-1 text-[10px] text-slate-600">Selected report sample size</p>
                </div>
            </div>
            <div className="mt-4 flex flex-wrap justify-between gap-3 border-t border-white/[0.055] pt-3 text-[10px] text-slate-600">
                <span>Telemetry retention: {telemetry?.retention_days ?? "—"} days</span>
                <span>Oldest: {oldest ? formatDate(oldest) : "—"}</span>
                <span>Latest: {newest ? formatDate(newest) : "—"}</span>
            </div>
        </ChartPanel>
    );
}

export default function MonitoringAnalyticsCharts({
    reports,
    activeReport,
    telemetrySummary,
}: Props) {
    const latestReport = activeReport ?? [...reports].sort(
        (a, b) => new Date(b.generated_at).getTime() - new Date(a.generated_at).getTime(),
    )[0] ?? null;

    return (
        <section className="space-y-4">
            <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-300">Visual analytics</p>
                <h3 className="mt-1 text-lg font-semibold text-white">Monitoring analytics</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">Understand how drift signals evolve, how many features remain stable, and how much inference data is available.</p>
            </div>
            <div className="grid gap-4 xl:grid-cols-[1.35fr_0.85fr]">
                <DriftShareTrend reports={reports} />
                <FeatureHealthChart report={latestReport} />
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
                <PredictionDriftHistory reports={reports} />
                <DataCoveragePanel report={latestReport} telemetry={telemetrySummary} />
            </div>
        </section>
    );
}
