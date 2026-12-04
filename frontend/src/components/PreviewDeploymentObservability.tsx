import type { ReactNode } from "react";

interface MetricPoint {
    time: string;
    cpu: number;
    memory: number;
    pids: number;
    rx: number;
    tx: number;
}

const SAMPLE_METRICS: MetricPoint[] = [
    { time: "09:55", cpu: 22, memory: 69, pids: 10, rx: 0.34, tx: 0.21 },
    { time: "10:00", cpu: 26, memory: 70, pids: 11, rx: 0.42, tx: 0.28 },
    { time: "10:05", cpu: 24, memory: 71, pids: 11, rx: 0.38, tx: 0.25 },
    { time: "10:10", cpu: 31, memory: 73, pids: 12, rx: 0.56, tx: 0.34 },
    { time: "10:15", cpu: 35, memory: 74, pids: 13, rx: 0.68, tx: 0.43 },
    { time: "10:20", cpu: 29, memory: 75, pids: 13, rx: 0.51, tx: 0.31 },
    { time: "10:25", cpu: 38, memory: 77, pids: 14, rx: 0.82, tx: 0.46 },
    { time: "10:30", cpu: 34, memory: 78, pids: 14, rx: 0.74, tx: 0.41 },
    { time: "10:35", cpu: 30, memory: 79, pids: 13, rx: 0.62, tx: 0.39 },
    { time: "10:40", cpu: 36, memory: 80, pids: 14, rx: 0.91, tx: 0.52 },
    { time: "10:45", cpu: 33, memory: 81, pids: 14, rx: 0.77, tx: 0.44 },
    { time: "10:50", cpu: 32, memory: 80, pids: 14, rx: 0.71, tx: 0.48 },
];

function Panel({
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
                <h4 className="text-sm font-semibold text-slate-100">{title}</h4>
                <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>
            </div>
            {children}
        </section>
    );
}

function Legend({
    items,
}: {
    items: { label: string; color: string }[];
}) {
    return (
        <div className="flex flex-wrap gap-x-4 gap-y-2">
            {items.map((item) => (
                <span key={item.label} className="inline-flex items-center gap-2 text-[10px] text-slate-500">
                    <span className="size-2 rounded-full" style={{ backgroundColor: item.color }} />
                    {item.label}
                </span>
            ))}
        </div>
    );
}

function makeLine(values: number[], maxValue: number, width: number, height: number) {
    const left = 36;
    const right = 10;
    const top = 12;
    const bottom = 24;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;

    const points = values.map((value, index) => {
        const x = values.length === 1
            ? left + plotWidth / 2
            : left + (index / (values.length - 1)) * plotWidth;
        const y = top + (1 - Math.min(maxValue, Math.max(0, value)) / maxValue) * plotHeight;
        return { x, y };
    });

    return {
        points,
        path: points.map((point, index) =>
            `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`,
        ).join(" "),
        left,
        right,
        top,
        bottom,
        plotHeight,
        plotWidth,
    };
}

function ResourceTrendChart() {
    const width = 720;
    const height = 220;
    const cpu = makeLine(SAMPLE_METRICS.map((point) => point.cpu), 100, width, height);
    const memory = makeLine(SAMPLE_METRICS.map((point) => point.memory), 100, width, height);

    return (
        <Panel
            title="CPU and memory utilization"
            description="Illustrative five-minute resource history for customer-churn-api."
        >
            <div className="rounded-xl border border-white/[0.04] bg-[#080d16] p-2 sm:p-3">
                <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Sample CPU and memory utilization line chart">
                    {[0, 25, 50, 75, 100].map((tick) => {
                        const y = cpu.top + (1 - tick / 100) * cpu.plotHeight;
                        return (
                            <g key={tick}>
                                <line x1={cpu.left} x2={width - cpu.right} y1={y} y2={y} stroke="#334155" strokeDasharray="3 5" strokeOpacity="0.55" />
                                <text x={cpu.left - 8} y={y + 3} textAnchor="end" fill="#64748b" fontSize="10">{tick}%</text>
                            </g>
                        );
                    })}
                    <path d={cpu.path} fill="none" stroke="#818cf8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                    <path d={memory.path} fill="none" stroke="#22d3ee" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                    {cpu.points.map((point, index) => (
                        <g key={SAMPLE_METRICS[index].time}>
                            <circle cx={point.x} cy={point.y} r="3.5" fill="#818cf8" stroke="#080d16" strokeWidth="1.5" />
                            <circle cx={memory.points[index].x} cy={memory.points[index].y} r="3.5" fill="#22d3ee" stroke="#080d16" strokeWidth="1.5" />
                        </g>
                    ))}
                    {[0, 3, 6, 9, 11].map((index) => (
                        <text key={SAMPLE_METRICS[index].time} x={cpu.points[index].x} y={height - 5} textAnchor="middle" fill="#64748b" fontSize="10">
                            {SAMPLE_METRICS[index].time}
                        </text>
                    ))}
                </svg>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <Legend items={[{ label: "CPU utilization", color: "#818cf8" }, { label: "Memory utilization", color: "#22d3ee" }]} />
                <span className="text-[10px] text-slate-600">12 synthetic samples · 5-minute window</span>
            </div>
        </Panel>
    );
}

function NetworkThroughputChart() {
    const width = 520;
    const height = 190;
    const left = 38;
    const top = 12;
    const bottom = 28;
    const plotHeight = height - top - bottom;
    const maxValue = 1.2;
    const groupWidth = (width - left - 12) / SAMPLE_METRICS.length;
    const barWidth = Math.min(11, groupWidth * 0.34);

    return (
        <Panel
            title="Network throughput"
            description="Sample inbound and outbound rates, shown in MB/s."
        >
            <div className="rounded-xl border border-white/[0.04] bg-[#080d16] p-2 sm:p-3">
                <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Sample network throughput grouped bar chart">
                    {[0, 0.3, 0.6, 0.9, 1.2].map((tick) => {
                        const y = top + (1 - tick / maxValue) * plotHeight;
                        return (
                            <g key={tick}>
                                <line x1={left} x2={width - 8} y1={y} y2={y} stroke="#334155" strokeDasharray="3 5" strokeOpacity="0.55" />
                                <text x={left - 7} y={y + 3} textAnchor="end" fill="#64748b" fontSize="9">{tick.toFixed(1)}</text>
                            </g>
                        );
                    })}
                    {SAMPLE_METRICS.map((point, index) => {
                        const groupX = left + index * groupWidth + groupWidth / 2;
                        const rxHeight = (point.rx / maxValue) * plotHeight;
                        const txHeight = (point.tx / maxValue) * plotHeight;
                        return (
                            <g key={point.time}>
                                <rect x={groupX - barWidth - 1} y={top + plotHeight - rxHeight} width={barWidth} height={rxHeight} rx="2" fill="#818cf8" />
                                <rect x={groupX + 1} y={top + plotHeight - txHeight} width={barWidth} height={txHeight} rx="2" fill="#22d3ee" />
                                {index % 3 === 0 && (
                                    <text x={groupX} y={height - 8} textAnchor="middle" fill="#64748b" fontSize="9">{point.time}</text>
                                )}
                            </g>
                        );
                    })}
                </svg>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <Legend items={[{ label: "Received", color: "#818cf8" }, { label: "Transmitted", color: "#22d3ee" }]} />
                <span className="text-[10px] text-slate-600">Sample rates · MB/s</span>
            </div>
        </Panel>
    );
}

function ProcessCapacityPanel() {
    const current = SAMPLE_METRICS[SAMPLE_METRICS.length - 1].pids;
    const limit = 64;
    const percentage = (current / limit) * 100;
    const peak = Math.max(...SAMPLE_METRICS.map((point) => point.pids));

    return (
        <Panel
            title="Process capacity"
            description="Serving container process count relative to its configured PID limit."
        >
            <div className="rounded-xl border border-white/[0.04] bg-[#080d16] p-4 sm:p-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <p className="text-[10px] uppercase tracking-wider text-slate-500">Current processes</p>
                        <p className="mt-2 text-3xl font-bold tabular-nums text-white">{current}<span className="ml-1 text-base font-medium text-slate-500">/ {limit}</span></p>
                    </div>
                    <div className="text-right">
                        <p className="text-[10px] text-slate-500">Peak in sample</p>
                        <p className="mt-1 text-lg font-semibold tabular-nums text-slate-200">{peak} PIDs</p>
                    </div>
                </div>
                <div className="mt-5 h-3 overflow-hidden rounded-full bg-white/[0.07]">
                    <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400" style={{ width: `${percentage}%` }} />
                </div>
                <div className="mt-2 flex items-center justify-between text-[10px] text-slate-600">
                    <span>0 PIDs</span>
                    <span>{percentage.toFixed(1)}% of configured limit</span>
                    <span>{limit} PIDs</span>
                </div>
                <div className="mt-5 grid grid-cols-3 gap-2">
                    {[
                        ["Resource profile", "Small"],
                        ["CPU limit", "0.5 vCPU"],
                        ["Memory limit", "512 MB"],
                    ].map(([label, value]) => (
                        <div key={label} className="rounded-lg border border-white/[0.05] bg-white/[0.02] p-3">
                            <p className="text-[9px] text-slate-500">{label}</p>
                            <p className="mt-1.5 text-xs font-semibold text-slate-200">{value}</p>
                        </div>
                    ))}
                </div>
            </div>
        </Panel>
    );
}

export default function PreviewDeploymentObservability() {
    return (
        <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-lg font-semibold text-white">Resource history</h3>
                    <p className="mt-1 text-xs text-slate-500">Example of the live charts available after connecting a local runtime.</p>
                </div>
                <span className="rounded-md border border-indigo-400/20 bg-indigo-400/[0.07] px-2.5 py-1.5 text-[9px] font-bold uppercase tracking-wider text-indigo-300">
                    Illustrative data
                </span>
            </div>

            <div className="grid gap-5 xl:grid-cols-2">
                <ResourceTrendChart />
                <NetworkThroughputChart />
                <ProcessCapacityPanel />
                <Panel title="Sample runtime snapshot" description="A static snapshot that demonstrates the information exposed by the deployment metrics API.">
                    <div className="grid grid-cols-2 gap-3">
                        {[
                            ["CPU utilization", "32.0%", "text-indigo-300"],
                            ["Memory usage", "412 / 512 MB", "text-cyan-300"],
                            ["Network RX", "0.71 MB/s", "text-violet-300"],
                            ["Network TX", "0.48 MB/s", "text-sky-300"],
                        ].map(([label, value, color]) => (
                            <div key={label} className="rounded-xl border border-white/[0.055] bg-white/[0.02] p-4">
                                <p className="text-[10px] text-slate-500">{label}</p>
                                <p className={`mt-2 text-lg font-bold tabular-nums ${color}`}>{value}</p>
                            </div>
                        ))}
                    </div>
                    <p className="mt-4 text-[10px] leading-5 text-slate-600">All values and time-series samples in this panel are fictional and are not fetched from Docker or the local backend.</p>
                </Panel>
            </div>
        </section>
    );
}
