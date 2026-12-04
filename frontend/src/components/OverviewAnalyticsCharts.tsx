import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import type { Dataset } from "../services/datasets";
import type { PreprocessingRun } from "../services/preprocessing";
import type { TrainingRun } from "../services/training";
import type { RegisteredModel } from "../services/registry";
import type { Deployment } from "../services/deployments";

interface Props {
    datasets: Dataset[];
    datasetTotal: number;
    preprocessingRuns: PreprocessingRun[];
    preprocessingTotal: number;
    trainingRuns: TrainingRun[];
    trainingTotal: number;
    registeredModels: RegisteredModel[];
    deployments: Deployment[];
    deploymentTotal: number;
}

type ActivityKind = "datasets" | "preprocessing" | "training" | "registry" | "deployments";
type ActivityRange = 7 | 30 | 90;

interface ActivityEvent {
    timestamp: number;
    kind: ActivityKind;
}

interface ActivityBucket {
    label: string;
    values: Record<ActivityKind, number>;
}

const ACTIVITY_META: { key: ActivityKind; label: string; color: string }[] = [
    { key: "datasets", label: "Datasets", color: "#22d3ee" },
    { key: "preprocessing", label: "Preparation", color: "#818cf8" },
    { key: "training", label: "Training", color: "#a78bfa" },
    { key: "registry", label: "Registry", color: "#34d399" },
    { key: "deployments", label: "Deployments", color: "#fbbf24" },
];

const TRAINING_STATUS = [
    { key: "completed", label: "Completed", color: "#34d399" },
    { key: "running", label: "Running", color: "#60a5fa" },
    { key: "queued", label: "Queued", color: "#fbbf24" },
    { key: "failed", label: "Failed", color: "#fb7185" },
] as const;

const DEPLOYMENT_STATUS = [
    { key: "running", label: "Running", color: "#34d399" },
    { key: "starting", label: "Starting", color: "#60a5fa" },
    { key: "configured", label: "Configured", color: "#818cf8" },
    { key: "stopped", label: "Stopped", color: "#64748b" },
    { key: "stopping", label: "Stopping", color: "#fbbf24" },
    { key: "failed", label: "Failed", color: "#fb7185" },
] as const;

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
                        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-300">{eyebrow}</p>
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

function parseDate(value: string | null | undefined): number | null {
    if (!value) return null;
    const timestamp = new Date(value).getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
}

function formatCount(value: number): string {
    return value.toLocaleString();
}

function LifecycleInventory({
    datasetTotal,
    preprocessingTotal,
    trainingTotal,
    registeredVersionCount,
    deploymentTotal,
}: {
    datasetTotal: number;
    preprocessingTotal: number;
    trainingTotal: number;
    registeredVersionCount: number;
    deploymentTotal: number;
}) {
    const items = [
        { label: "Datasets", value: datasetTotal, color: "#22d3ee", code: "01" },
        { label: "Preprocessing runs", value: preprocessingTotal, color: "#818cf8", code: "02" },
        { label: "Training experiments", value: trainingTotal, color: "#a78bfa", code: "03" },
        { label: "Model versions", value: registeredVersionCount, color: "#34d399", code: "04" },
        { label: "Deployments", value: deploymentTotal, color: "#fbbf24", code: "05" },
    ];
    const maximum = Math.max(1, ...items.map((item) => item.value));

    return (
        <ChartPanel eyebrow="LIFECYCLE INVENTORY" title="Workspace assets by stage" description="Recorded objects across the machine-learning lifecycle. These are inventory totals, not conversion or success rates.">
            <div className="space-y-4">
                {items.map((item) => (
                    <div key={item.label}>
                        <div className="mb-2 flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-2.5">
                                <span className="text-[9px] font-bold tabular-nums text-slate-600">{item.code}</span>
                                <span className="truncate text-xs font-medium text-slate-300">{item.label}</span>
                            </div>
                            <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-100">{formatCount(item.value)}</span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.055]">
                            <div
                                className="h-full rounded-full transition-[width] duration-500"
                                style={{ width: `${(item.value / maximum) * 100}%`, backgroundColor: item.color }}
                            />
                        </div>
                    </div>
                ))}
            </div>
            <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 border-t border-white/[0.055] pt-4 text-[10px] text-slate-600">
                <span>Data assets</span>
                <span>Experiments</span>
                <span>Registry and serving resources</span>
            </div>
        </ChartPanel>
    );
}

function ActivityTimeline({
    events,
}: {
    events: ActivityEvent[];
}) {
    const [range, setRange] = useState<ActivityRange>(30);
    const [now, setNow] = useState<number | null>(null);

    useEffect(() => {
        const timeoutId = window.setTimeout(() => setNow(Date.now()), 0);
        return () => window.clearTimeout(timeoutId);
    }, [events, range]);

    const buckets = useMemo<ActivityBucket[]>(() => {
        const bucketCount = range === 7 ? 7 : range === 30 ? 6 : 9;
        if (now === null) return [];
        const start = now - range * 24 * 60 * 60 * 1000;
        const bucketDuration = (now - start) / bucketCount;
        const values: ActivityBucket[] = Array.from({ length: bucketCount }, (_, index) => {
            const bucketStart = start + index * bucketDuration;
            const label = new Date(bucketStart).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
            });
            return {
                label,
                values: {
                    datasets: 0,
                    preprocessing: 0,
                    training: 0,
                    registry: 0,
                    deployments: 0,
                },
            };
        });

        events.forEach((event) => {
            if (event.timestamp < start || event.timestamp > now) return;
            const index = Math.min(
                bucketCount - 1,
                Math.max(0, Math.floor((event.timestamp - start) / bucketDuration)),
            );
            values[index].values[event.kind] += 1;
        });

        return values;
    }, [events, now, range]);

    const totalEvents = buckets.reduce(
        (sum, bucket) => sum + Object.values(bucket.values).reduce((bucketSum, value) => bucketSum + value, 0),
        0,
    );
    const maximum = Math.max(1, ...buckets.map((bucket) =>
        Object.values(bucket.values).reduce((sum, value) => sum + value, 0),
    ));

    return (
        <ChartPanel
            eyebrow="WORKSPACE ACTIVITY"
            title="Lifecycle activity over time"
            description="Volume of recorded dataset, preparation, training, registry and deployment events in the selected time window."
            action={(
                <div className="flex rounded-lg border border-white/[0.07] bg-white/[0.02] p-1">
                    {([7, 30, 90] as ActivityRange[]).map((days) => (
                        <button
                            type="button"
                            key={days}
                            onClick={() => setRange(days)}
                            aria-pressed={range === days}
                            className={`rounded-md px-2.5 py-1.5 text-[10px] font-semibold transition ${range === days ? "bg-indigo-500/20 text-indigo-200" : "text-slate-500 hover:text-slate-300"}`}
                        >
                            {days}D
                        </button>
                    ))}
                </div>
            )}
        >
            {now === null ? (
                <EmptyState>Loading activity...</EmptyState>
            ) : totalEvents === 0 ? (
                <EmptyState>No lifecycle events were recorded in the last {range} days. Try a longer time window or continue using the workspace to build activity history.</EmptyState>
            ) : (
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-xs text-slate-400"><strong className="font-semibold text-white">{totalEvents.toLocaleString()}</strong> recorded events</p>
                        <p className="text-[10px] text-slate-600">{range === 7 ? "Daily" : range === 30 ? "Five-day" : "Ten-day"} buckets</p>
                    </div>
                    <div className="overflow-hidden rounded-xl border border-white/[0.04] bg-[#080d16] p-3">
                        <div className="flex h-48 items-end gap-2 sm:gap-3">
                            {buckets.map((bucket, bucketIndex) => {
                                const bucketTotal = Object.values(bucket.values).reduce((sum, value) => sum + value, 0);
                                return (
                                    <div key={`${bucket.label}-${bucketIndex}`} className="flex h-full min-w-0 flex-1 flex-col justify-end">
                                        <div className="flex h-[calc(100%-24px)] items-end justify-center gap-[2px] sm:gap-1" title={`${bucket.label}: ${bucketTotal} events`}>
                                            {ACTIVITY_META.map((item) => {
                                                const value = bucket.values[item.key];
                                                const height = bucketTotal > 0 ? (value / maximum) * 100 : 0;
                                                return (
                                                    <div
                                                        key={item.key}
                                                        className="min-w-0 flex-1 rounded-t-[3px] transition-[height] duration-300"
                                                        style={{ height: `${height}%`, backgroundColor: item.color, opacity: value > 0 ? 0.95 : 0.12 }}
                                                        title={`${item.label}: ${value}`}
                                                    />
                                                );
                                            })}
                                        </div>
                                        <p className="mt-2 truncate text-center text-[9px] tabular-nums text-slate-600">{bucket.label}</p>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-2">
                        {ACTIVITY_META.map((item) => (
                            <span key={item.key} className="flex items-center gap-1.5 text-[10px] text-slate-500">
                                <span className="size-2 rounded-sm" style={{ backgroundColor: item.color }} />
                                {item.label}
                            </span>
                        ))}
                    </div>
                    <p className="text-[10px] leading-5 text-slate-600">Activity is derived from the records currently loaded by the workspace APIs (up to 100 per list). Registry events use the model-version creation timestamps.</p>
                </div>
            )}
        </ChartPanel>
    );
}

function StatusDistribution({
    title,
    description,
    items,
    statuses,
    totalLabel,
}: {
    title: string;
    description: string;
    items: { status: string }[];
    statuses: readonly { key: string; label: string; color: string }[];
    totalLabel: string;
}) {
    const counts = statuses.map((status) => ({
        ...status,
        count: items.filter((item) => item.status === status.key).length,
    }));
    const knownCount = counts.reduce((sum, status) => sum + status.count, 0);
    const otherCount = Math.max(0, items.length - knownCount);
    const total = items.length;

    return (
        <div>
            <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                    <h5 className="text-xs font-semibold text-slate-200">{title}</h5>
                    <p className="mt-1 text-[10px] leading-5 text-slate-600">{description}</p>
                </div>
                <span className="text-[10px] text-slate-600">{totalLabel}</span>
            </div>
            {total === 0 ? (
                <EmptyState>No records available.</EmptyState>
            ) : (
                <div className="space-y-3">
                    <div className="flex h-3 overflow-hidden rounded-full bg-white/[0.06]" role="img" aria-label={counts.map((status) => `${status.label}: ${status.count}`).join(", ")}>
                        {counts.filter((status) => status.count > 0).map((status) => (
                            <span key={status.key} title={`${status.label}: ${status.count}`} style={{ width: `${(status.count / total) * 100}%`, backgroundColor: status.color }} />
                        ))}
                        {otherCount > 0 && <span title={`Other: ${otherCount}`} style={{ width: `${(otherCount / total) * 100}%`, backgroundColor: "#64748b" }} />}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        {counts.map((status) => (
                            <div key={status.key} className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.045] bg-white/[0.012] px-3 py-2">
                                <span className="flex min-w-0 items-center gap-2 text-[10px] text-slate-500">
                                    <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: status.color }} />
                                    <span className="truncate">{status.label}</span>
                                </span>
                                <strong className="text-xs tabular-nums text-slate-200">{status.count}</strong>
                            </div>
                        ))}
                    </div>
                    {otherCount > 0 && <p className="text-[10px] text-slate-600">{otherCount} record(s) have an unrecognized status.</p>}
                </div>
            )}
        </div>
    );
}

function OperationsStatus({
    trainingRuns,
    trainingTotal,
    deployments,
    deploymentTotal,
}: {
    trainingRuns: TrainingRun[];
    trainingTotal: number;
    deployments: Deployment[];
    deploymentTotal: number;
}) {
    return (
        <ChartPanel eyebrow="OPERATIONAL STATE" title="Experiment and deployment status" description="Current state distribution for the experiment and serving records loaded by the overview dashboard.">
            <div className="grid gap-6 md:grid-cols-2">
                <StatusDistribution
                    title="Training experiments"
                    description="Queued, active, completed and failed jobs."
                    items={trainingRuns}
                    statuses={TRAINING_STATUS}
                    totalLabel={`${trainingRuns.length} / ${trainingTotal} loaded`}
                />
                <div className="md:border-l md:border-white/[0.06] md:pl-6">
                    <StatusDistribution
                        title="Deployments"
                        description="Configured, transitioning, running, stopped and failed instances."
                        items={deployments}
                        statuses={DEPLOYMENT_STATUS}
                        totalLabel={`${deployments.length} / ${deploymentTotal} loaded`}
                    />
                </div>
            </div>
            {(trainingTotal > trainingRuns.length || deploymentTotal > deployments.length) && (
                <p className="mt-4 border-t border-white/[0.055] pt-3 text-[10px] leading-5 text-slate-600">Status distributions reflect the records loaded on this page (up to 100 per API list), while the totals show all stored records.</p>
            )}
        </ChartPanel>
    );
}

export default function OverviewAnalyticsCharts({
    datasets,
    datasetTotal,
    preprocessingRuns,
    preprocessingTotal,
    trainingRuns,
    trainingTotal,
    registeredModels,
    deployments,
    deploymentTotal,
}: Props) {
    const registeredVersionCount = registeredModels.reduce(
        (total, model) => total + model.versions.length,
        0,
    );

    const events = useMemo<ActivityEvent[]>(() => {
        const result: ActivityEvent[] = [];
        datasets.forEach((dataset) => {
            const timestamp = parseDate(dataset.created_at);
            if (timestamp !== null) result.push({ timestamp, kind: "datasets" });
        });
        preprocessingRuns.forEach((run) => {
            const timestamp = parseDate(run.created_at);
            if (timestamp !== null) result.push({ timestamp, kind: "preprocessing" });
        });
        trainingRuns.forEach((run) => {
            const timestamp = parseDate(run.created_at);
            if (timestamp !== null) result.push({ timestamp, kind: "training" });
        });
        registeredModels.forEach((model) => {
            model.versions.forEach((version) => {
                const timestamp = Number(version.creation_timestamp);
                if (Number.isFinite(timestamp) && timestamp > 0) {
                    result.push({ timestamp, kind: "registry" });
                }
            });
        });
        deployments.forEach((deployment) => {
            const timestamp = parseDate(deployment.updated_at || deployment.created_at);
            if (timestamp !== null) result.push({ timestamp, kind: "deployments" });
        });
        return result;
    }, [datasets, preprocessingRuns, trainingRuns, registeredModels, deployments]);

    return (
        <section className="space-y-4">
            <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-300">Visual analytics</p>
                <h3 className="mt-1 text-lg font-semibold text-white">Workspace analytics</h3>
                <p className="mt-1 text-xs leading-5 text-slate-500">A consolidated view of lifecycle inventory, recent work and current operational states.</p>
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
                <LifecycleInventory
                    datasetTotal={datasetTotal}
                    preprocessingTotal={preprocessingTotal}
                    trainingTotal={trainingTotal}
                    registeredVersionCount={registeredVersionCount}
                    deploymentTotal={deploymentTotal}
                />
                <ActivityTimeline events={events} />
            </div>
            <OperationsStatus
                trainingRuns={trainingRuns}
                trainingTotal={trainingTotal}
                deployments={deployments}
                deploymentTotal={deploymentTotal}
            />
        </section>
    );
}
