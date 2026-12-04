import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import WorkspaceSectionCard from "./WorkspaceSectionCard";
import WorkspaceHowToUse from "./WorkspaceHowToUse";
import { MobileWorkspaceNavigation } from "./WorkspaceNavigation";
import BrandLogo from "./BrandLogo";
import PreviewDeploymentObservability
    from "./PreviewDeploymentObservability";

import {
    WORKSPACE_NAV_GROUPS,
    WORKSPACE_META,
    type WorkspaceView,
} from "./workspaceNavgroupMeta";

import {
    PreviewOverviewCharts,
    PreviewDatasetCharts,
    PreviewTrainingCharts,
    PreviewRegistryCharts,
    PreviewMonitoringCharts,
} from "./PreviewLifecycleCharts";

interface Props {
    onExit: () => void;
}

const SOCIAL_LINKS = [
    { label: "GitHub", href: "https://github.com/RajeshMondal000" },
    { label: "LinkedIn", href: "https://www.linkedin.com/in/rajesh-mondal000/" },
    { label: "Portfolio", href: "https://rajesh-mondal.pages.dev/" },
];

const DEMO_DATASETS = [
    {
        name: "customer_churn_sample.csv",
        rows: "7,043",
        columns: 21,
        size: "1.8 MB",
        status: "Processed",
    },
    {
        name: "titanic_survival_sample.csv",
        rows: "891",
        columns: 12,
        size: "96 KB",
        status: "Processed",
    },
    {
        name: "house_prices_sample.csv",
        rows: "1,460",
        columns: 81,
        size: "420 KB",
        status: "Uploaded",
    },
];

const DEMO_TRAINING_RUNS = [
    {
        id: "demo-run-a81c2",
        name: "Random Forest Classifier",
        dataset: "customer_churn_sample",
        status: "Completed",
        score: "0.884",
        duration: "42 sec",
    },
    {
        id: "demo-run-b73d9",
        name: "Logistic Regression",
        dataset: "customer_churn_sample",
        status: "Completed",
        score: "0.821",
        duration: "18 sec",
    },
    {
        id: "demo-run-c92e4",
        name: "Decision Tree Classifier",
        dataset: "customer_churn_sample",
        status: "Completed",
        score: "0.846",
        duration: "24 sec",
    },
];

const DEMO_FEATURE_DRIFT = [
    { name: "MonthlyCharges", psi: 0.24, level: "Moderate" },
    { name: "Tenure", psi: 0.08, level: "Stable" },
    { name: "TotalCharges", psi: 0.19, level: "Moderate" },
    { name: "Contract", psi: 0.04, level: "Stable" },
    { name: "InternetService", psi: 0.32, level: "High" },
];

const DEMO_ACTIVITY = [
    {
        title: "Model deployment created",
        detail: "customer-churn-api · Production",
        time: "Today · 10:42 AM",
    },
    {
        title: "Model version registered",
        detail: "customer-churn-classifier · v2",
        time: "Today · 10:15 AM",
    },
    {
        title: "Training experiment completed",
        detail: "Random Forest Classifier",
        time: "Yesterday · 4:35 PM",
    },
    {
        title: "Dataset preprocessing completed",
        detail: "customer_churn_sample.csv",
        time: "Yesterday · 3:50 PM",
    },
];

const DEMO_MODELS = [
    {
        name: "customer-churn-classifier",
        version: "2",
        framework: "Scikit-learn",
        status: "READY",
        accuracy: "88.4%",
        alias: "champion",
    },
    {
        name: "titanic-survival-classifier",
        version: "1",
        framework: "Scikit-learn",
        status: "READY",
        accuracy: "84.7%",
        alias: "staging",
    },
];

const DEMO_DEPLOYMENTS = [
    {
        name: "customer-churn-api",
        model: "customer-churn-classifier",
        version: "2",
        environment: "Production",
        status: "Running",
        cpu: "0.5 CPU",
        memory: "412 MB / 512 MB",
        profile: "Small",
    },
    {
        name: "titanic-prediction-api",
        model: "titanic-survival-classifier",
        version: "1",
        environment: "Development",
        status: "Stopped",
        cpu: "1 CPU",
        memory: "—",
        profile: "Standard",
    },
];

const DEMO_WORKFLOW = [
    {
        number: "01",
        title: "Dataset ingestion",
        detail: "Import and inspect source datasets.",
        view: "datasets" as WorkspaceView,
    },
    {
        number: "02",
        title: "Data preparation",
        detail: "Clean data and generate train/test splits.",
        view: "datasets" as WorkspaceView,
    },
    {
        number: "03",
        title: "Model training",
        detail: "Compare algorithms and evaluate experiments.",
        view: "training" as WorkspaceView,
    },
    {
        number: "04",
        title: "Model registration",
        detail: "Manage model versions and aliases.",
        view: "registry" as WorkspaceView,
    },
    {
        number: "05",
        title: "Model deployment",
        detail: "Create isolated serving containers.",
        view: "deployments" as WorkspaceView,
    },
    {
        number: "06",
        title: "Model monitoring",
        detail: "Track inference behaviour and data drift.",
        view: "monitoring" as WorkspaceView,
    },
];

function DemoBadge({
    children,
}: {
    children: ReactNode;
}) {
    return (
        <span className="inline-flex rounded-md border border-indigo-400/20 bg-indigo-400/[0.07] px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-indigo-300">
            {children}
        </span>
    );
}

function DemoStatus({
    value,
}: {
    value: string;
}) {
    const style =
        value.toLowerCase() === "running" ||
            value.toLowerCase() === "completed" ||
            value.toLowerCase() === "ready" ||
            value.toLowerCase() === "processed"
            ? "border-emerald-400/15 bg-emerald-400/[0.06] text-emerald-300"
            : value.toLowerCase() === "high" ||
                value.toLowerCase() === "moderate"
                ? "border-amber-400/15 bg-amber-400/[0.06] text-amber-300"
                : "border-white/10 bg-white/[0.04] text-slate-400";

    return (
        <span className={`inline-flex rounded-md border px-2 py-1 text-[10px] font-semibold ${style}`}>
            {value}
        </span>
    );
}

function DemoMetric({
    label,
    value,
    detail,
}: {
    label: string;
    value: string;
    detail: string;
}) {
    return (
        <div className="rounded-xl border border-white/[0.07] bg-[#0d1420] p-4 sm:p-5">
            <p className="text-xs text-slate-500">
                {label}
            </p>

            <p className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                {value}
            </p>

            <p className="mt-1.5 text-[10px] text-slate-600 sm:text-xs">
                {detail}
            </p>
        </div>
    );
}

function DemoPanel({
    title,
    description,
    children,
    action,
}: {
    title: string;
    description?: string;
    children: ReactNode;
    action?: ReactNode;
}) {
    return (
        <section className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0d1420]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4 sm:px-6">
                <div>
                    <h3 className="text-base font-semibold text-white">
                        {title}
                    </h3>

                    {description && (
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                            {description}
                        </p>
                    )}
                </div>

                {action}
            </div>

            <div className="p-5 sm:p-6">
                {children}
            </div>
        </section>
    );
}

function DemoUnavailableButton({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            disabled
            title="Available after connecting your local runtime"
            className="cursor-not-allowed rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2 text-xs font-semibold text-slate-500 opacity-70"
        >
            {children}
        </button>
    );
}

function PreviewModeNotice({
    onExit,
}: {
    onExit: () => void;
}) {
    const [expanded, setExpanded] = useState(true);

    const noticeRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!expanded) return;

        function handleOutsideClick(event: PointerEvent) {
            const target = event.target;

            if (
                target instanceof Node &&
                !noticeRef.current?.contains(target)
            ) {
                setExpanded(false);
            }
        }

        function handleEscape(event: KeyboardEvent) {
            if (event.key === "Escape") {
                setExpanded(false);
            }
        }

        document.addEventListener("pointerdown", handleOutsideClick);
        document.addEventListener("keydown", handleEscape);

        return () => {
            document.removeEventListener("pointerdown", handleOutsideClick);
            document.removeEventListener("keydown", handleEscape);
        };
    }, [expanded]);

    return (
        <div
            ref={noticeRef}
            className="fixed bottom-4 right-4 z-[80] w-[min(340px,calc(100vw-2rem))]"
        >

            {expanded ? (
                <div
                    role="status"
                    aria-live="polite"
                    className="overflow-hidden rounded-xl border border-indigo-400/20 bg-[#111925]/95 p-4 shadow-2xl shadow-black/50 backdrop-blur-xl"
                >
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2">
                            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-indigo-400/[0.10] text-sm font-bold text-indigo-300">
                                i
                            </span>

                            <div>
                                <p className="text-xs  font-semibold text-white">
                                    Preview mode
                                </p>

                                <p className="mt-0.5 text-[10px] text-indigo-300">
                                    Sample information only
                                </p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => setExpanded(false)}
                            aria-label="Minimize preview information"
                            className="grid size-7 shrink-0 place-items-center rounded-md text-slate-500 transition hover:bg-white/[0.06] hover:text-white"
                        >
                            ×
                        </button>
                    </div>

                    <p className="mt-3 text-[11px] leading-5 text-slate-400">
                        All displayed datasets, training results,
                        models, deployments and monitoring records
                        are fictional examples. No local backend is
                        connected and no real operations are performed.
                    </p>

                    <button
                        type="button"
                        onClick={onExit}
                        className="mt-3 w-full rounded-lg border border-indigo-400/20 bg-indigo-500/[0.08] px-3 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/[0.16]"
                    >
                        Connect local runtime →
                    </button>
                </div>
            ) : (
                <button
                    type="button"
                    onClick={() => setExpanded(true)}
                    className="ml-auto flex items-center gap-2 rounded-full border border-indigo-400/25 bg-[#111925]/95 px-4 py-2.5 text-xs font-semibold text-indigo-200 shadow-xl shadow-black/40 backdrop-blur-xl transition hover:bg-indigo-500/15"
                >
                    <span className="size-2 rounded-full bg-indigo-400" />
                    Preview mode
                    <span className="text-[10px] text-slate-500">
                        ⓘ
                    </span>
                </button>
            )}
        </div>
    );
}

/* ---------------------------------------------
   PREVIEW INTRODUCTION
--------------------------------------------- */

function PreviewSectionIntro({
    view,
}: {
    view: WorkspaceView;
}) {
    const common = {
        datasets: {
            eyebrow: "DATA MANAGEMENT",
            title: "Dataset workspace",
            description:
                "Upload CSV datasets, inspect records, analyse column statistics and data quality, prepare training and test data, and reuse saved preprocessing pipelines.",
            imageSrc: "/images/modelops-datasets.webp",
            imageAlt: "Dataset ingestion and data analysis",
        },
        lineage: {
            eyebrow: "DATA PROVENANCE",
            title: "Dataset lineage explorer",
            description:
                "Trace a source dataset through preprocessing, training experiments, model registration and deployment. Understand how each stage contributes to a production model.",
            imageSrc: "/images/modelops-lineage.webp",
            imageAlt: "Machine learning dataset lineage",
        },
        training: {
            eyebrow: "MODEL DEVELOPMENT",
            title: "Training workspace",
            description:
                "Configure classification and regression experiments, compare candidate algorithms, evaluate model performance and track training results through MLflow.",
            imageSrc: "/images/modelops-training.webp",
            imageAlt: "Machine learning training and experiment evaluation",
        },
        registry: {
            eyebrow: "MODEL LIFECYCLE",
            title: "Model registry and inference",
            description:
                "Register completed experiments, manage model versions and aliases, inspect model metadata and explore how registered models are used for inference.",
            imageSrc: "/images/modelops-registry.webp",
            imageAlt: "Machine learning model registry",
        },
        deployments: {
            eyebrow: "MODEL SERVING",
            title: "Deployment management",
            description:
                "Explore model deployment configurations, isolated serving containers, resource profiles, endpoint health, runtime metrics and prediction testing.",
            imageSrc: "/images/modelops-deployments.webp",
            imageAlt: "Containerized model deployment",
        },
        monitoring: {
            eyebrow: "MODEL OBSERVABILITY",
            title: "Monitoring dashboard",
            description:
                "Inspect model monitoring reports, feature distribution changes, prediction drift, reference baselines and inference telemetry.",
            imageSrc: "/images/modelops-monitoring.webp",
            imageAlt: "Model observability and drift monitoring",
        },
    };

    if (view === "overview") {
        return (
            <WorkspaceSectionCard
                variant="featured"
                eyebrow="WELCOME TO MODELOPS · PREVIEW"
                title="Build, manage and deploy machine learning models in one place."
                description="Explore the complete ModelOps experience using illustrative sample data. Discover dataset management, preprocessing, experiment tracking, model registration, containerized deployment and model monitoring — all without connecting a local backend."
                imageSrc="/images/modelops-overview.webp"
                imageAlt="ModelOps machine learning lifecycle overview"
            />
        );
    }

    return (
        <WorkspaceSectionCard
            eyebrow={common[view].eyebrow}
            title={common[view].title}
            description={common[view].description}
            imageSrc={common[view].imageSrc}
            imageAlt={common[view].imageAlt}
        />
    );
}


/* ---------------------------------------------
   OVERVIEW DEMO
--------------------------------------------- */

function PreviewOverview({
    onNavigate,
}: {
    onNavigate: (view: WorkspaceView) => void;
}) {
    return (
        <div className="space-y-4">

            <div className="mb-4">
                <h3 className="text-lg font-semibold text-white">
                    Workspace summary
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                    Current records from your local runtime.
                </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <DemoMetric
                    label="Datasets"
                    value="3"
                    detail="Illustrative source files"
                />

                <DemoMetric
                    label="Preprocessing runs"
                    value="5"
                    detail="Example preparation history"
                />

                <DemoMetric
                    label="Training experiments"
                    value="8"
                    detail="6 completed · 2 archived"
                />

                <DemoMetric
                    label="Model versions"
                    value="3"
                    detail="2 registered models"
                />

                <DemoMetric
                    label="Deployments"
                    value="2"
                    detail="1 running · 1 stopped"
                />
            </div>

            <PreviewOverviewCharts />


            <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">

                <DemoPanel
                    title="Your ML workflow"
                    description="Explore the different stages of the machine learning lifecycle."
                >
                    <div className="space-y-2.5">
                        {DEMO_WORKFLOW.map((step) => (
                            <button
                                type="button"
                                key={step.number}
                                onClick={() => onNavigate(step.view)}
                                className="flex w-full items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.015] p-3 text-left transition hover:border-indigo-400/20 hover:bg-indigo-500/[0.04]"
                            >
                                <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-indigo-400/20 bg-indigo-500/[0.08] text-[10px] font-bold text-indigo-300">
                                    {step.number}
                                </span>

                                <span className="min-w-0 flex-1">
                                    <span className="block text-sm font-semibold text-slate-200">
                                        {step.title}
                                    </span>

                                    <span className="mt-1 block text-xs text-slate-500">
                                        {step.detail}
                                    </span>
                                </span>

                                <span className="text-xs text-slate-600">
                                    →
                                </span>
                            </button>
                        ))}
                    </div>
                </DemoPanel>


                <DemoPanel
                    title="Recent activity"
                    description="Example records from a sample ML project."
                >
                    <div className="space-y-4">
                        {DEMO_ACTIVITY.map((item) => (
                            <div
                                key={item.title}
                                className="flex gap-3"
                            >
                                <span className="mt-1.5 size-2 shrink-0 rounded-full bg-indigo-400" />

                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-medium text-slate-200">
                                        {item.title}
                                    </p>

                                    <p className="mt-1 truncate text-xs text-slate-500">
                                        {item.detail}
                                    </p>

                                    <p className="mt-1.5 text-[10px] text-slate-600">
                                        {item.time}
                                    </p>
                                </div>
                            </div>
                        ))}
                    </div>
                </DemoPanel>
            </div>


            <DemoPanel
                title="Sample datasets"
                description="Fictional records used to demonstrate the dataset workspace."
            >
                <div className="grid gap-3 md:grid-cols-3">
                    {DEMO_DATASETS.map((dataset) => (
                        <div
                            key={dataset.name}
                            className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4"
                        >
                            <div className="flex items-center justify-between gap-2">
                                <DemoBadge>CSV</DemoBadge>
                                <DemoStatus value={dataset.status} />
                            </div>

                            <p className="mt-3 truncate text-sm font-semibold text-slate-200">
                                {dataset.name}
                            </p>

                            <p className="mt-2 text-xs text-slate-500">
                                {dataset.rows} rows · {dataset.columns} columns
                            </p>
                        </div>
                    ))}
                </div>
            </DemoPanel>
        </div>
    );
}


/* ---------------------------------------------
   DATASETS DEMO
--------------------------------------------- */

function PreviewDatasets() {
    return (
        <div className="space-y-5">

            <div className="grid gap-3 sm:grid-cols-3">
                <DemoMetric label="Total datasets" value="3" detail="Example records" />
                <DemoMetric label="Stored files" value="3" detail="Sample CSV files" />
                <DemoMetric label="Preprocessing runs" value="5" detail="Illustrative pipelines" />
            </div>

            <DemoPanel
                title="Dataset catalogue"
                description="A sample of how uploaded datasets and their metadata appear."
                action={<DemoUnavailableButton>+ Upload dataset</DemoUnavailableButton>}
            >
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[650px] text-left text-sm">
                        <thead className="text-[10px] uppercase tracking-wider text-slate-500">
                            <tr>
                                <th className="px-3 py-3">Dataset</th>
                                <th className="px-3 py-3">Rows</th>
                                <th className="px-3 py-3">Columns</th>
                                <th className="px-3 py-3">Size</th>
                                <th className="px-3 py-3">Status</th>
                                <th className="px-3 py-3">Actions</th>
                            </tr>
                        </thead>

                        <tbody className="divide-y divide-white/[0.06]">
                            {DEMO_DATASETS.map((dataset) => (
                                <tr key={dataset.name}>
                                    <td className="px-3 py-4 font-medium text-slate-200">
                                        {dataset.name}
                                    </td>

                                    <td className="px-3 py-4 tabular-nums text-slate-400">
                                        {dataset.rows}
                                    </td>

                                    <td className="px-3 py-4 tabular-nums text-slate-400">
                                        {dataset.columns}
                                    </td>

                                    <td className="px-3 py-4 text-slate-400">
                                        {dataset.size}
                                    </td>

                                    <td className="px-3 py-4">
                                        <DemoStatus value={dataset.status} />
                                    </td>

                                    <td className="px-3 py-4">
                                        <span className="text-[10px] text-slate-600">
                                            Preview · Profile
                                        </span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </DemoPanel>


            <DemoPanel
                title="Dataset preview"
                description="Example rows from customer_churn_sample.csv."
                action={<DemoBadge>Sample records</DemoBadge>}
            >
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[650px] text-left text-xs">
                        <thead className="bg-white/[0.03] text-slate-500">
                            <tr>
                                {["CustomerID", "Tenure", "Contract", "MonthlyCharges", "Churn"].map((column) => (
                                    <th key={column} className="px-4 py-3 font-semibold">
                                        {column}
                                    </th>
                                ))}
                            </tr>
                        </thead>

                        <tbody className="divide-y divide-white/[0.05] text-slate-300">
                            {[
                                ["C0001", "12", "Month-to-month", "$69.50", "Yes"],
                                ["C0002", "48", "Two year", "$89.20", "No"],
                                ["C0003", "7", "Month-to-month", "$45.10", "Yes"],
                                ["C0004", "36", "One year", "$78.90", "No"],
                            ].map((row) => (
                                <tr key={row[0]}>
                                    {row.map((cell, index) => (
                                        <td key={index} className="px-4 py-3">
                                            {cell}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </DemoPanel>


            <DemoPanel
                title="Data preparation"
                description="Example preprocessing pipeline configuration."
            >
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {[
                        ["Missing values", "Median / most frequent"],
                        ["Numeric scaling", "StandardScaler"],
                        ["Categorical encoding", "One-hot encoding"],
                        ["Train/test split", "80% / 20%"],
                    ].map(([label, value]) => (
                        <div key={label} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                            <p className="text-[10px] text-slate-500">{label}</p>
                            <p className="mt-2 text-xs font-semibold text-slate-200">{value}</p>
                        </div>
                    ))}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-slate-500">
                        Pipeline: churn-cleaning-v1
                    </p>
                    <DemoUnavailableButton>Prepare dataset</DemoUnavailableButton>
                </div>
            </DemoPanel>
            <PreviewDatasetCharts />
        </div>
    );
}


/* ---------------------------------------------
   LINEAGE DEMO
--------------------------------------------- */

function PreviewLineage() {
    const nodes = [
        ["01", "Source dataset", "customer_churn_sample.csv · 7,043 rows"],
        ["02", "Preprocessing run", "prep-demo-2026-001 · Train/test split"],
        ["03", "Training experiment", "run-demo-a81c2 · Random Forest"],
        ["04", "Registered model", "customer-churn-classifier · Version 2"],
        ["05", "Deployment", "customer-churn-api · Production"],
    ];

    return (
        <div className="space-y-5">
            <DemoPanel
                title="Selected source dataset"
                description="The following lineage graph is generated from fictional sample records."
                action={<DemoBadge>Demo lineage</DemoBadge>}
            >
                <div className="grid gap-3 sm:grid-cols-3">
                    <DemoMetric label="Rows" value="7,043" detail="Source records" />
                    <DemoMetric label="Columns" value="21" detail="Input features" />
                    <DemoMetric label="File type" value="CSV" detail="Sample dataset" />
                </div>
            </DemoPanel>

            <DemoPanel
                title="Lifecycle lineage"
                description="Illustrative relationships from original dataset to serving deployment."
            >
                <div className="mx-auto max-w-3xl space-y-0">
                    {nodes.map(([number, title, detail], index) => (
                        <div key={number}>
                            <div className="flex items-center gap-4 rounded-xl border border-white/[0.08] bg-white/[0.025] p-4">
                                <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-indigo-400/20 bg-indigo-500/[0.08] text-xs font-bold text-indigo-300">
                                    {number}
                                </span>

                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold text-slate-200">
                                        {title}
                                    </p>

                                    <p className="mt-1 break-words text-xs text-slate-500">
                                        {detail}
                                    </p>
                                </div>

                                <DemoBadge>Sample</DemoBadge>
                            </div>

                            {index < nodes.length - 1 && (
                                <div className="flex h-8 items-center pl-8">
                                    <div className="h-full border-l border-dashed border-indigo-400/30" />
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            </DemoPanel>
        </div>
    );
}


/* ---------------------------------------------
   TRAINING DEMO
--------------------------------------------- */

function PreviewTraining() {
    return (
        <div className="space-y-5">

            <div className="grid gap-3 sm:grid-cols-3">
                <DemoMetric label="Total experiments" value="8" detail="Sample experiment history" />
                <DemoMetric label="Completed" value="6" detail="Illustrative completed runs" />
                <DemoMetric label="Best F1 score" value="0.884" detail="Random Forest sample" />
            </div>

            <DemoPanel
                title="Experiment configuration"
                description="Example settings used to demonstrate the training interface."
                action={<DemoBadge>Read-only demo</DemoBadge>}
            >
                <div className="grid gap-4 sm:grid-cols-2">
                    {[
                        ["Prepared dataset", "customer_churn_sample"],
                        ["Task type", "Classification"],
                        ["Candidate models", "Logistic Regression, Random Forest, Decision Tree"],
                        ["Selection metric", "F1 weighted"],
                        ["Cross-validation", "3 folds"],
                        ["Random state", "42"],
                    ].map(([label, value]) => (
                        <div key={label}>
                            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                {label}
                            </p>

                            <div className="rounded-lg border border-white/[0.07] bg-[#080d16] px-3 py-3 text-xs text-slate-300">
                                {value}
                            </div>
                        </div>
                    ))}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-[11px] text-slate-600">
                        Real experiments require a connected runtime.
                    </p>
                    <DemoUnavailableButton>Start training experiment</DemoUnavailableButton>
                </div>
            </DemoPanel>

            <DemoPanel
                title="Candidate score comparison"
                description="Illustrative F1 weighted scores from the sample experiment."
                action={<DemoBadge>Sample data</DemoBadge>}
            >
                <div className="space-y-5">
                    {[
                        {
                            name: "Random Forest",
                            score: 0.884,
                            selected: true,
                        },
                        {
                            name: "Decision Tree",
                            score: 0.846,
                            selected: false,
                        },
                        {
                            name: "Logistic Regression",
                            score: 0.821,
                            selected: false,
                        },
                    ].map((model) => (
                        <div key={model.name}>
                            <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-medium text-slate-200">
                                        {model.name}
                                    </span>

                                    {model.selected && (
                                        <span className="rounded-md border border-emerald-400/15 bg-emerald-400/[0.06] px-2 py-0.5 text-[9px] font-semibold text-emerald-300">
                                            BEST
                                        </span>
                                    )}
                                </div>

                                <span className="text-xs font-bold tabular-nums text-slate-200">
                                    {model.score.toFixed(3)}
                                </span>
                            </div>

                            <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
                                <div
                                    className={`h-full rounded-full ${model.selected
                                        ? "bg-gradient-to-r from-emerald-500 to-cyan-400"
                                        : "bg-gradient-to-r from-indigo-500 to-violet-400"
                                        }`}
                                    style={{
                                        width: `${model.score * 100}%`,
                                    }}
                                />
                            </div>
                        </div>
                    ))}

                    <div className="flex justify-between border-t border-white/[0.06] pt-3 text-[10px] text-slate-600">
                        <span>0.00</span>
                        <span>0.25</span>
                        <span>0.50</span>
                        <span>0.75</span>
                        <span>1.00</span>
                    </div>

                    <p className="text-[10px] leading-5 text-slate-600">
                        These values are fictional preview data. Connected
                        experiments use actual cross-validation results.
                    </p>
                </div>
            </DemoPanel>


            <DemoPanel
                title="Candidate model comparison"
                description="Fictional evaluation metrics for the demonstration dataset."
            >
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[550px] text-left text-xs">
                        <thead className="text-[10px] uppercase tracking-wider text-slate-500">
                            <tr>
                                <th className="px-3 py-3">Algorithm</th>
                                <th className="px-3 py-3">Accuracy</th>
                                <th className="px-3 py-3">Precision</th>
                                <th className="px-3 py-3">Recall</th>
                                <th className="px-3 py-3">F1 weighted</th>
                            </tr>
                        </thead>

                        <tbody className="divide-y divide-white/[0.06] text-slate-300">
                            {[
                                ["Random Forest", "89.1%", "88.7%", "88.2%", "0.884"],
                                ["Logistic Regression", "83.0%", "82.5%", "81.8%", "0.821"],
                                ["Decision Tree", "85.2%", "84.9%", "84.3%", "0.846"],
                            ].map((row) => (
                                <tr key={row[0]}>
                                    {row.map((cell, index) => (
                                        <td key={index} className={`px-3 py-4 ${index === 4 ? "font-bold text-emerald-300" : ""}`}>
                                            {cell}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </DemoPanel>


            <DemoPanel
                title="Training history"
                description="Example experiment records."
            >
                <div className="space-y-3">
                    {DEMO_TRAINING_RUNS.map((run) => (
                        <div key={run.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-slate-200">
                                    {run.name}
                                </p>

                                <p className="mt-1 truncate text-[10px] text-slate-600">
                                    {run.id} · {run.dataset}
                                </p>
                            </div>

                            <span className="text-xs tabular-nums text-slate-400">
                                F1 {run.score}
                            </span>

                            <span className="text-xs text-slate-500">
                                {run.duration}
                            </span>

                            <DemoStatus value={run.status} />
                        </div>
                    ))}
                </div>
            </DemoPanel>
            <PreviewTrainingCharts />
        </div>
    );
}


/* ---------------------------------------------
   REGISTRY DEMO
--------------------------------------------- */

function PreviewRegistry() {
    return (
        <div className="space-y-5">

            <div className="grid gap-3 sm:grid-cols-3">
                <DemoMetric label="Registered models" value="2" detail="Sample model catalogue" />
                <DemoMetric label="Total versions" value="3" detail="Illustrative versions" />
                <DemoMetric label="Ready versions" value="2" detail="Example deployment candidates" />
            </div>

            <DemoPanel
                title="Registered models"
                description="Example model metadata, versions and lifecycle states."
            >
                <div className="space-y-3">
                    {DEMO_MODELS.map((model) => (
                        <div key={model.name} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                    <p className="text-sm font-semibold text-slate-200">
                                        {model.name}
                                    </p>

                                    <p className="mt-1 text-xs text-slate-500">
                                        {model.framework} · Version {model.version}
                                    </p>
                                </div>

                                <DemoStatus value={model.status} />
                            </div>

                            <div className="mt-4 grid gap-3 sm:grid-cols-3">
                                <div>
                                    <p className="text-[10px] text-slate-600">Accuracy</p>
                                    <p className="mt-1 text-sm font-semibold text-white">{model.accuracy}</p>
                                </div>

                                <div>
                                    <p className="text-[10px] text-slate-600">Alias</p>
                                    <p className="mt-1 text-sm font-semibold text-indigo-300">{model.alias}</p>
                                </div>

                                <div>
                                    <p className="text-[10px] text-slate-600">Version</p>
                                    <p className="mt-1 text-sm font-semibold text-white">v{model.version}</p>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </DemoPanel>

            <PreviewRegistryCharts />


            <DemoPanel
                title="Inference preview"
                description="Example prediction response from a fictional registered model."
                action={<DemoBadge>Illustrative output</DemoBadge>}
            >
                <div className="grid gap-4 lg:grid-cols-2">
                    <div className="rounded-xl border border-white/[0.06] bg-[#080d16] p-4">
                        <p className="text-xs font-semibold text-slate-300">
                            Example input
                        </p>

                        <pre className="mt-3 overflow-x-auto text-[11px] leading-6 text-indigo-200">
                            {`{
  "tenure": 8,
  "monthly_charges": 74.5,
  "contract": "Month-to-month",
  "internet_service": "Fiber optic"
}`}
                        </pre>
                    </div>

                    <div className="rounded-xl border border-emerald-400/15 bg-emerald-400/[0.035] p-4">
                        <p className="text-xs font-semibold text-emerald-300">
                            Example prediction
                        </p>

                        <p className="mt-4 text-3xl font-bold text-white">
                            0.82
                        </p>

                        <p className="mt-1 text-xs text-slate-400">
                            Churn probability · Sample output
                        </p>

                        <p className="mt-4 inline-flex rounded-md border border-amber-400/20 bg-amber-400/[0.05] px-2 py-1 text-[10px] font-semibold text-amber-300">
                            Predicted class: Yes
                        </p>
                    </div>
                </div>
            </DemoPanel>
        </div>
    );
}


/* ---------------------------------------------
   DEPLOYMENTS DEMO
--------------------------------------------- */

function PreviewDeployments() {
    return (
        <div className="space-y-5">

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <DemoMetric label="Total deployments" value="2" detail="Sample deployment records" />
                <DemoMetric label="Running" value="1" detail="Example active container" />
                <DemoMetric label="Stopped" value="1" detail="Example stopped container" />
                <DemoMetric label="Failed" value="0" detail="Sample status records" />
            </div>

            <DemoPanel
                title="Deployment catalogue"
                description="Example serving instances created from registered model versions."
                action={<DemoUnavailableButton>+ New deployment</DemoUnavailableButton>}
            >
                <div className="space-y-4">
                    {DEMO_DEPLOYMENTS.map((deployment) => (
                        <div key={deployment.name} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 sm:p-5">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                    <p className="text-sm font-semibold text-white">
                                        {deployment.name}
                                    </p>

                                    <p className="mt-1 text-xs text-slate-500">
                                        {deployment.model} · Version {deployment.version}
                                    </p>
                                </div>

                                <DemoStatus value={deployment.status} />
                            </div>

                            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                {[
                                    ["Environment", deployment.environment],
                                    ["Resource profile", deployment.profile],
                                    ["CPU limit", deployment.cpu],
                                    ["Memory", deployment.memory],
                                ].map(([label, value]) => (
                                    <div key={label}>
                                        <p className="text-[10px] uppercase tracking-wider text-slate-600">
                                            {label}
                                        </p>

                                        <p className="mt-1.5 text-xs font-medium text-slate-300">
                                            {value}
                                        </p>
                                    </div>
                                ))}
                            </div>

                            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
                                <p className="break-all font-mono text-[10px] text-slate-600">
                                    /preview/{deployment.name}/predict
                                </p>

                                <span className="text-[10px] text-slate-600">
                                    Endpoint example — not live
                                </span>
                            </div>
                        </div>
                    ))}
                </div>
            </DemoPanel>


            <DemoPanel
                title="Runtime observability"
                description="Illustrative resource utilization for the sample running deployment."
            >
                <div className="grid gap-4 sm:grid-cols-3">
                    {[
                        ["CPU utilization", "32%", "bg-indigo-400", "32%"],
                        ["Memory utilization", "412 MB", "bg-violet-400", "80%"],
                        ["Process count", "14 / 64", "bg-emerald-400", "22%"],
                    ].map(([label, value, color, width]) => (
                        <div key={label} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
                            <p className="text-xs text-slate-500">{label}</p>
                            <p className="mt-2 text-xl font-bold text-white">{value}</p>

                            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                                <div className={`h-full rounded-full ${color}`} style={{ width }} />
                            </div>
                        </div>
                    ))}
                </div>
            </DemoPanel>

            <PreviewDeploymentObservability />
        </div>
    );
}


/* ---------------------------------------------
   MONITORING DEMO
--------------------------------------------- */

function PreviewMonitoring() {
    return (
        <div className="space-y-5">

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <DemoMetric label="Drifted features" value="2 / 18" detail="Illustrative PSI analysis" />
                <DemoMetric label="Drift share" value="11.1%" detail="Example feature drift" />
                <DemoMetric label="Prediction drift" value="Detected" detail="Sample distribution result" />
                <DemoMetric label="Current records" value="1,200" detail="Sample evaluation records" />
            </div>

            <DemoPanel
                title="Monitoring configuration"
                description="Example model and analysis configuration."
                action={<DemoBadge>Sample configuration</DemoBadge>}
            >
                <div className="grid gap-4 sm:grid-cols-3">
                    {[
                        ["Registered model", "customer-churn-classifier"],
                        ["Model version", "Version 2"],
                        ["Monitoring window", "7 days"],
                    ].map(([label, value]) => (
                        <div key={label}>
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                {label}
                            </p>

                            <div className="mt-2 rounded-lg border border-white/[0.07] bg-[#080d16] px-3 py-3 text-xs text-slate-300">
                                {value}
                            </div>
                        </div>
                    ))}
                </div>

                <div className="mt-5 flex justify-end">
                    <DemoUnavailableButton>Run drift analysis</DemoUnavailableButton>
                </div>
            </DemoPanel>


            <DemoPanel
                title="Feature-level drift"
                description="Fictional Population Stability Index (PSI) values for demonstration purposes."
            >
                <div className="space-y-5">
                    {DEMO_FEATURE_DRIFT.map((feature) => (
                        <div key={feature.name}>
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <span className="text-xs font-medium text-slate-300">
                                    {feature.name}
                                </span>

                                <div className="flex items-center gap-3">
                                    <span className="text-xs tabular-nums text-slate-400">
                                        {feature.psi.toFixed(2)}
                                    </span>

                                    <DemoStatus value={feature.level} />
                                </div>
                            </div>

                            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.06]">
                                <div
                                    className={`h-full rounded-full ${feature.level === "High"
                                        ? "bg-red-400"
                                        : feature.level === "Moderate"
                                            ? "bg-amber-400"
                                            : "bg-emerald-400"
                                        }`}
                                    style={{
                                        width: `${Math.min(100, feature.psi * 100 / 0.4)}%`,
                                    }}
                                />
                            </div>
                        </div>
                    ))}
                </div>
            </DemoPanel>


            <DemoPanel
                title="Monitoring history"
                description="Example historical monitoring records."
            >
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[500px] text-left text-xs">
                        <thead className="text-[10px] uppercase tracking-wider text-slate-500">
                            <tr>
                                <th className="px-3 py-3">Generated</th>
                                <th className="px-3 py-3">Drifted features</th>
                                <th className="px-3 py-3">Drift share</th>
                                <th className="px-3 py-3">Status</th>
                            </tr>
                        </thead>

                        <tbody className="divide-y divide-white/[0.06] text-slate-300">
                            {[
                                ["02 Dec 2026 · 10:30", "2 / 18", "11.1%", "Drift detected"],
                                ["01 Dec 2026 · 10:30", "1 / 18", "5.6%", "Stable"],
                                ["30 Nov 2026 · 10:30", "0 / 18", "0.0%", "Stable"],
                            ].map((row) => (
                                <tr key={row[0]}>
                                    <td className="px-3 py-4">{row[0]}</td>
                                    <td className="px-3 py-4">{row[1]}</td>
                                    <td className="px-3 py-4">{row[2]}</td>
                                    <td className="px-3 py-4">
                                        <DemoStatus value={row[3]} />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </DemoPanel>
            <PreviewMonitoringCharts />
        </div>
    );
}


/* ---------------------------------------------
   MAIN PREVIEW WORKSPACE
--------------------------------------------- */

export default function PreviewWorkspace({
    onExit,
}: Props) {
    const [activeView, setActiveView] =
        useState<WorkspaceView>("overview");

    useLayoutEffect(() => {
        window.scrollTo(0, 0);
    }, [activeView]);

    return (
        <main className="min-h-screen min-h-[100svh] bg-[#080b12] text-slate-100">

            {/* DESKTOP SIDEBAR — MATCHES REAL WORKSPACE */}

            <aside className="fixed inset-y-0 left-0 z-40 hidden w-74 flex-col border-r border-white/[0.07] bg-[#0a0f18] lg:flex">

                {/* BRAND */}

                <div className="flex h-20 shrink-0 items-center border-b border-white/[0.07] px-6">
                    <BrandLogo size="sidebar" />
                </div>


                {/* NAVIGATION */}

                <nav
                    aria-label="Main navigation"
                    className="min-h-0 flex-1 overflow-y-auto px-3 py-2"
                >
                    {WORKSPACE_NAV_GROUPS.map((group, index) => (
                        <div
                            key={group.label}
                            className={[
                                index === 0
                                    ? "pb-3"
                                    : "border-t border-white/[0.08] py-3",
                            ].join(" ")}
                        >
                            <div className="space-y-1">
                                {group.items.map((item) => (
                                    <button
                                        type="button"
                                        key={item.id}
                                        onClick={() => setActiveView(item.id)}
                                        aria-current={
                                            activeView === item.id
                                                ? "page"
                                                : undefined
                                        }
                                        className={[
                                            "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition",
                                            activeView === item.id
                                                ? "border border-indigo-400/20 bg-indigo-500/15 text-indigo-200"
                                                : "border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-200",
                                        ].join(" ")}
                                    >
                                        <span
                                            className={[
                                                "grid size-7 shrink-0 place-items-center rounded-md text-[9px] font-bold tracking-wide",
                                                activeView === item.id
                                                    ? "bg-indigo-400/15 text-indigo-300"
                                                    : "bg-white/[0.04] text-slate-500",
                                            ].join(" ")}
                                        >
                                            {item.code}
                                        </span>

                                        <span className="font-medium">
                                            {item.label}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    ))}
                </nav>


                {/* PREVIEW SIDEBAR FOOTER */}

                <div className="shrink-0 border-t border-white/[0.07] p-3">

                    {/* PREVIEW MODE CARD (Red / Rose Glow) */}
                    <div className="group relative mb-3 overflow-hidden rounded-xl bg-rose-500/15 p-[1px] shadow-[0_0_16px_rgba(244,63,94,0.12)] transition-shadow duration-300 hover:shadow-[0_0_20px_rgba(244,63,94,0.25)]">
                        {/* Rotating boundary glow */}
                        <span
                            aria-hidden="true"
                            className="pointer-events-none absolute left-1/2 top-1/2 aspect-square w-[220%] -translate-x-1/2 -translate-y-1/2 animate-[spin_4s_linear_infinite] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_230deg,#fb7185_300deg,#f97316_340deg,transparent_360deg)] opacity-85 transition-opacity duration-300 group-hover:opacity-100"
                        />

                        {/* Inner surface */}
                        <div className="relative z-10 rounded-[11px] bg-[#0c121e] px-3 py-2.5">
                            <div className="flex items-center gap-2">
                                <span className="size-2 rounded-full bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.8)]" />

                                <span className="text-xs font-semibold text-rose-300">
                                    Preview mode
                                </span>
                            </div>

                            <p className="mt-1 text-[10px] text-slate-400">
                                Sample information only
                            </p>
                        </div>
                    </div>


                    {/* CONNECT LOCAL RUNTIME BUTTON (Emerald / Green Glow) */}
                    <button
                        type="button"
                        onClick={onExit}
                        className="group relative flex w-full items-center justify-center overflow-hidden rounded-lg bg-emerald-500/15 p-[1px] transition-shadow duration-300 hover:shadow-[0_0_18px_rgba(16,185,129,0.28)]"
                    >
                        {/* Rotating boundary glow */}
                        <span
                            aria-hidden="true"
                            className="pointer-events-none absolute left-1/2 top-1/2 aspect-square w-[220%] -translate-x-1/2 -translate-y-1/2 animate-[spin_3.5s_linear_infinite] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_230deg,#34d399_300deg,#2dd4bf_340deg,transparent_360deg)] opacity-80 transition-opacity duration-300 group-hover:opacity-100"
                        />

                        {/* Inner surface */}
                        <span className="relative z-10 flex w-full items-center justify-center rounded-[7px] bg-[#0c121e] px-3 py-2.5 text-xs font-semibold text-emerald-300 transition-colors duration-300 group-hover:bg-[#0f1926] group-hover:text-emerald-200">
                            ← Connect local runtime
                        </span>
                    </button>


                    {/* CONNECT / SOCIAL LINKS (Indigo / Sky Glow) */}
                    <div className="mt-3 border-t border-white/[0.05] pt-3">
                        <p className="mb-2 px-1 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-600">
                            Connect
                        </p>

                        <div className="grid grid-cols-3 gap-1.5">
                            {SOCIAL_LINKS.map((link) => (
                                <a
                                    key={link.label}
                                    href={link.href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="group relative flex items-center justify-center overflow-hidden rounded-lg bg-white/[0.07] p-[1px] transition-shadow duration-300 hover:shadow-[0_0_14px_rgba(99,102,241,0.28)]"
                                >
                                    {/* Rotating boundary glow */}
                                    <span
                                        aria-hidden="true"
                                        className="pointer-events-none absolute left-1/2 top-1/2 aspect-square w-[220%] -translate-x-1/2 -translate-y-1/2 animate-[spin_3s_linear_infinite] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_230deg,#818cf8_300deg,#38bdf8_340deg,transparent_360deg)] opacity-75 transition-opacity duration-300 group-hover:opacity-100"
                                    />

                                    {/* Inner surface */}
                                    <span className="relative z-10 flex w-full items-center justify-center gap-0.5 whitespace-nowrap rounded-[7px] bg-[#0c121e] px-1.5 py-1.5 text-[10px] font-medium text-slate-400 transition-colors duration-300 group-hover:bg-[#11192b] group-hover:text-indigo-200">
                                        <span>{link.label}</span>
                                        <span className="text-[9px] text-slate-500 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-indigo-300">
                                            ↗
                                        </span>
                                    </span>
                                </a>
                            ))}
                        </div>
                    </div>


                    <p className="mt-3 px-1 text-[9px] text-slate-700">
                        ModelOps · v0.1.0
                    </p>
                </div>

            </aside>


            {/* MAIN APPLICATION CONTAINER
                Uses the same spacing as App.tsx */}

            <div className="w-full px-5 py-3 sm:px-8 lg:pl-[352px]">

                {/* HEADER — HOW TO USE AT TOP RIGHT */}

                <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-5">

                    <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-400">
                            MODELOPS / WORKSPACE
                        </p>

                        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
                            {WORKSPACE_META[activeView].title}
                        </h1>
                    </div>

                    <div className="relative z-30">
                        <WorkspaceHowToUse key={activeView} activeView={activeView} />
                    </div>

                </header>


                {/* MOBILE NAVIGATION — SHARED WITH REAL WEBSITE */}

                <MobileWorkspaceNavigation
                    activeView={activeView}
                    onNavigate={setActiveView}
                />


                {/* WORKSPACE CONTENT */}

                <section className="space-y-8">

                    {/* SECTION DETAIL CARD */}

                    <PreviewSectionIntro view={activeView} />


                    {/* SECTION CONTENT */}

                    {activeView === "overview" && (
                        <PreviewOverview
                            onNavigate={setActiveView}
                        />
                    )}

                    {activeView === "datasets" && (
                        <PreviewDatasets />
                    )}

                    {activeView === "lineage" && (
                        <PreviewLineage />
                    )}

                    {activeView === "training" && (
                        <PreviewTraining />
                    )}

                    {activeView === "registry" && (
                        <PreviewRegistry />
                    )}

                    {activeView === "deployments" && (
                        <PreviewDeployments />
                    )}

                    {activeView === "monitoring" && (
                        <PreviewMonitoring />
                    )}

                </section>


                {/* FOOTER — MATCHES REAL WORKSPACE */}

                <footer className="mt-16 border-t border-white/10 pt-6 text-xs text-slate-600">
                    ModelOps · Open-source MLOps Platform · v0.1.0 · Preview
                </footer>

            </div>


            {/* FLOATING PREVIEW INFORMATION */}

            <PreviewModeNotice onExit={onExit} />

        </main>
    );
}