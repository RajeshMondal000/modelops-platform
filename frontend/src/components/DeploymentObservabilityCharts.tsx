import { useMemo } from "react";
import type { ReactNode } from "react";

export interface DeploymentMetricSample {
    sampled_at: string;
    cpu_percent: number | null;
    memory_percent: number | null;
    pids_current: number | null;
    pids_limit: number | null;
    network_rx_bytes: number | null;
    network_tx_bytes: number | null;
    network_rx_bytes_per_second: number | null;
    network_tx_bytes_per_second: number | null;
}

interface Props {
    history: DeploymentMetricSample[];
}

interface Series {
    label: string;
    values: number[];
    color: string;
}

function ChartPanel({
    eyebrow,
    title,
    description,
    children,
}: {
    eyebrow: string;
    title: string;
    description: string;
    children: ReactNode;
}) {
    return (
        <section className="min-w-0 rounded-2xl border border-white/[0.07] bg-[#0d1420] p-5 sm:p-6">
            <div className="mb-5">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-300">
                    {eyebrow}
                </p>
                <h4 className="mt-1 text-sm font-semibold text-slate-100">{title}</h4>
                <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">{description}</p>
            </div>
            {children}
        </section>
    );
}

function EmptyChart({ children }: { children: ReactNode }) {
    return (
        <div className="flex min-h-32 items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-white/[0.015] px-5 py-7 text-center text-xs leading-5 text-slate-500">
            {children}
        </div>
    );
}

function formatTime(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatRate(value: number | null): string {
    if (value == null || !Number.isFinite(value)) return "—";
    if (value < 1024) return `${value.toFixed(1)} B/s`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB/s`;
    return `${(value / (1024 * 1024)).toFixed(2)} MiB/s`;
}

function TrendChart({
    series,
    fixedMaximum,
    valueFormatter,
    emptyLabel,
}: {
    series: Series[];
    fixedMaximum?: number;
    valueFormatter: (value: number) => string;
    emptyLabel: string;
}) {
    const chart = useMemo(() => {
        const width = 720;
        const height = 172;
        const left = 12;
        const right = 12;
        const top = 12;
        const bottom = 28;
        const plotWidth = width - left - right;
        const plotHeight = height - top - bottom;
        const allValues = series.flatMap((item) => item.values).filter(Number.isFinite);
        const dataMaximum = Math.max(0, ...allValues);
        const maximum = fixedMaximum ?? Math.max(1, Math.ceil(dataMaximum / 25) * 25);
        const paths = series.map((item) => {
            const points = item.values.map((value, index) => {
                const x = item.values.length <= 1
                    ? left + plotWidth
                    : left + (index / (item.values.length - 1)) * plotWidth;
                const y = top + (1 - Math.max(0, Math.min(maximum, value)) / maximum) * plotHeight;
                return { x, y, value };
            });
            return {
                ...item,
                points,
                path: points.map((point, index) =>
                    `${index === 0 ? "M" : "L"}${point.x.toFixed(2)},${point.y.toFixed(2)}`,
                ).join(" "),
            };
        });
        return { width, height, left, right, top, bottom, plotWidth, plotHeight, maximum, paths };
    }, [series, fixedMaximum]);

    const hasSamples = series.some((item) => item.values.length > 0);
    if (!hasSamples) return <EmptyChart>{emptyLabel}</EmptyChart>;

    return (
        <div className="overflow-hidden rounded-xl border border-white/[0.04] bg-[#080d16] p-2 sm:p-3">
            <div className="mb-2 flex items-center justify-between px-2 text-[10px] text-slate-600">
                <span>Scale: 0 – {valueFormatter(chart.maximum)}</span>
                <span>{series[0]?.values.length ?? 0} samples</span>
            </div>
            <svg
                viewBox={`0 0 ${chart.width} ${chart.height}`}
                className="h-auto w-full"
                role="img"
                aria-label="Deployment resource utilization history"
            >
                {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
                    const y = chart.top + (1 - fraction) * chart.plotHeight;
                    return (
                        <line
                            key={fraction}
                            x1={chart.left}
                            x2={chart.width - chart.right}
                            y1={y}
                            y2={y}
                            stroke="#334155"
                            strokeDasharray="2 5"
                            strokeOpacity="0.48"
                        />
                    );
                })}
                {chart.paths.map((item) => (
                    <g key={item.label}>
                        {item.points.length > 1 && (
                            <path
                                d={item.path}
                                fill="none"
                                stroke={item.color}
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        )}
                        {item.points.length > 0 && (
                            <>
                                <circle
                                    cx={item.points[item.points.length - 1].x}
                                    cy={item.points[item.points.length - 1].y}
                                    r="4.5"
                                    fill={item.color}
                                    stroke="#080d16"
                                    strokeWidth="2"
                                />
                                <title>{`${item.label}: ${valueFormatter(item.points[item.points.length - 1].value)}`}</title>
                            </>
                        )}
                    </g>
                ))}
                <text x={chart.left} y={chart.height - 7} fill="#64748b" fontSize="10" textAnchor="start">Oldest</text>
                <text x={chart.width - chart.right} y={chart.height - 7} fill="#64748b" fontSize="10" textAnchor="end">Latest</text>
            </svg>
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 px-2">
                {series.map((item) => (
                    <span key={item.label} className="flex items-center gap-2 text-[10px] text-slate-500">
                        <span className="h-0.5 w-4 rounded-full" style={{ backgroundColor: item.color }} />
                        {item.label}
                    </span>
                ))}
            </div>
        </div>
    );
}

function ResourceTrends({ history }: { history: DeploymentMetricSample[] }) {
    const cpuValues = history
        .filter((sample) => sample.cpu_percent != null)
        .map((sample) => sample.cpu_percent as number);
    const memoryValues = history
        .filter((sample) => sample.memory_percent != null)
        .map((sample) => sample.memory_percent as number);

    const latestCpu = cpuValues[cpuValues.length - 1] ?? null;
    const latestMemory = memoryValues[memoryValues.length - 1] ?? null;
    const cpuPeak = Math.max(0, ...cpuValues);
    const memoryPeak = Math.max(0, ...memoryValues);

    return (
        <ChartPanel
            eyebrow="RESOURCE UTILIZATION"
            title="CPU and memory trends"
            description="Five-second Docker statistics snapshots. CPU percentage follows Docker's host-core reporting and can exceed 100% on multi-core hosts; memory percentage is relative to the container memory limit."
        >
            {history.length === 0 ? (
                <EmptyChart>Waiting for the first resource sample. Keep the Monitoring tab open to collect up to five minutes of history.</EmptyChart>
            ) : (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-3">
                            <p className="text-[10px] text-slate-500">Current CPU</p>
                            <p className="mt-1.5 text-xl font-bold tabular-nums text-cyan-300">
                                {latestCpu == null ? "—" : `${latestCpu.toFixed(2)}%`}
                            </p>
                            <p className="mt-1 text-[10px] text-slate-600">Peak {cpuPeak.toFixed(2)}%</p>
                        </div>
                        <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-3">
                            <p className="text-[10px] text-slate-500">Current memory</p>
                            <p className="mt-1.5 text-xl font-bold tabular-nums text-violet-300">
                                {latestMemory == null ? "—" : `${latestMemory.toFixed(2)}%`}
                            </p>
                            <p className="mt-1 text-[10px] text-slate-600">Peak {memoryPeak.toFixed(2)}%</p>
                        </div>
                    </div>
                    <div className="grid gap-4 xl:grid-cols-2">
                        <div>
                            <p className="mb-2 text-xs font-medium text-slate-400">CPU utilization</p>
                            <TrendChart
                                series={[{
                                    label: "CPU",
                                    values: cpuValues,
                                    color: "#67e8f9",
                                }]}
                                valueFormatter={(value) => `${value.toFixed(0)}%`}
                                emptyLabel="CPU samples are not available yet."
                            />
                        </div>
                        <div>
                            <p className="mb-2 text-xs font-medium text-slate-400">Memory utilization</p>
                            <TrendChart
                                series={[{
                                    label: "Memory",
                                    values: memoryValues,
                                    color: "#a78bfa",
                                }]}
                                fixedMaximum={100}
                                valueFormatter={(value) => `${value.toFixed(0)}%`}
                                emptyLabel="Memory samples are not available yet."
                            />
                        </div>
                    </div>
                </div>
            )}
        </ChartPanel>
    );
}

function ProcessCapacity({ history }: { history: DeploymentMetricSample[] }) {
    const valid = history.filter(
        (sample) => sample.pids_current != null && sample.pids_limit != null && sample.pids_limit > 0,
    );
    const latest = valid[valid.length - 1];
    const peak = Math.max(0, ...valid.map((sample) => sample.pids_current as number));
    const limit = latest?.pids_limit ?? null;
    const current = latest?.pids_current ?? null;
    const percentage = current != null && limit != null && limit > 0
        ? Math.min(100, (current / limit) * 100)
        : null;

    return (
        <ChartPanel
            eyebrow="PROCESS CAPACITY"
            title="Container process usage"
            description="Current Linux process/thread count compared with the configured PIDs limit, including the recent in-session trend."
        >
            {!latest ? (
                <EmptyChart>Process samples will appear with the first successful metrics poll.</EmptyChart>
            ) : (
                <div className="space-y-4">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                        <div>
                            <p className="text-[10px] text-slate-500">Current processes</p>
                            <p className="mt-1 text-2xl font-bold tabular-nums text-white">{current?.toLocaleString()} <span className="text-sm font-medium text-slate-500">/ {limit?.toLocaleString()}</span></p>
                        </div>
                        <div className="text-right">
                            <p className="text-[10px] text-slate-500">Peak observed</p>
                            <p className="mt-1 text-lg font-semibold tabular-nums text-slate-200">{peak.toLocaleString()}</p>
                        </div>
                    </div>
                    <div>
                        <div className="mb-2 flex items-center justify-between text-[10px] text-slate-500">
                            <span>PIDs limit utilization</span>
                            <span className="font-semibold tabular-nums text-slate-300">{percentage?.toFixed(1)}%</span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                                className="h-full rounded-full bg-cyan-400 transition-all duration-500"
                                style={{ width: `${percentage ?? 0}%` }}
                            />
                        </div>
                    </div>
                    <TrendChart
                        series={[{
                            label: "Current PIDs",
                            values: valid.map((sample) => sample.pids_current as number),
                            color: "#22d3ee",
                        }]}
                        fixedMaximum={limit ?? undefined}
                        valueFormatter={(value) => value.toFixed(0)}
                        emptyLabel="Process samples are not available yet."
                    />
                </div>
            )}
        </ChartPanel>
    );
}

function NetworkThroughput({ history }: { history: DeploymentMetricSample[] }) {
    const valid = history.filter(
        (sample) => sample.network_rx_bytes_per_second != null || sample.network_tx_bytes_per_second != null,
    );
    const rxValues = valid.map((sample) => sample.network_rx_bytes_per_second ?? 0);
    const txValues = valid.map((sample) => sample.network_tx_bytes_per_second ?? 0);
    const latest = valid[valid.length - 1];
    const peak = Math.max(0, ...rxValues, ...txValues);

    return (
        <ChartPanel
            eyebrow="NETWORK ACTIVITY"
            title="Network throughput"
            description="Receive and transmit rates derived from consecutive cumulative Docker network counters. The first sample establishes the baseline and has no rate."
        >
            {valid.length === 0 ? (
                <EmptyChart>Network throughput will appear after at least two metrics samples.</EmptyChart>
            ) : (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-3">
                            <p className="text-[10px] text-slate-500">Inbound</p>
                            <p className="mt-1.5 text-lg font-bold tabular-nums text-emerald-300">
                                {formatRate(latest?.network_rx_bytes_per_second ?? null)}
                            </p>
                        </div>
                        <div className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-3">
                            <p className="text-[10px] text-slate-500">Outbound</p>
                            <p className="mt-1.5 text-lg font-bold tabular-nums text-sky-300">
                                {formatRate(latest?.network_tx_bytes_per_second ?? null)}
                            </p>
                        </div>
                    </div>
                    <TrendChart
                        series={[
                            { label: "Inbound", values: rxValues, color: "#34d399" },
                            { label: "Outbound", values: txValues, color: "#38bdf8" },
                        ]}
                        valueFormatter={(value) => formatRate(value)}
                        emptyLabel="Network samples are not available yet."
                    />
                    <p className="text-[10px] text-slate-600">Peak observed throughput: {formatRate(peak)}</p>
                </div>
            )}
        </ChartPanel>
    );
}

export default function DeploymentObservabilityCharts({ history }: Props) {
    const sampleCount = history.length;
    const firstSample = history[0]?.sampled_at;
    const lastSample = history[sampleCount - 1]?.sampled_at;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h4 className="text-sm font-semibold text-white">Resource history</h4>
                    <p className="mt-1 text-xs text-slate-500">
                        Last {sampleCount} of 60 in-session samples · approximately five minutes at a five-second refresh interval.
                    </p>
                </div>
                {firstSample && lastSample && (
                    <span className="rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-1.5 text-[10px] text-slate-500">
                        {formatTime(firstSample)} – {formatTime(lastSample)}
                    </span>
                )}
            </div>
            <div className="grid gap-4">
                <ResourceTrends history={history} />
                <div className="grid gap-4 xl:grid-cols-2">
                    <ProcessCapacity history={history} />
                    <NetworkThroughput history={history} />
                </div>
            </div>
            <p className="text-[10px] leading-5 text-slate-600">
                Samples are kept in browser memory only and reset when you leave this deployment detail view or restart the deployment. They are not persisted as long-term monitoring history.
            </p>
        </div>
    );
}
