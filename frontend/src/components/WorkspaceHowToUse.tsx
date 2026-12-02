import { useEffect, useRef, useState } from "react";

import type { WorkspaceView } from "./workspaceNavgroupMeta";

interface Guide {
    heading: string;
    description: string;
    steps: string[];
}

const GUIDES: Record<WorkspaceView, Guide> = {
    overview: {
        heading: "Using the Overview",
        description: "Use this page to understand the current state of your ML workspace.",
        steps: [
            "Review dataset, preprocessing, training, registry and deployment summaries.",
            "Use the ML workflow section to navigate to each stage.",
            "Check recent activity to see the latest recorded operations.",
        ],
    },

    datasets: {
        heading: "Working with datasets",
        description: "Upload and inspect your source data before starting an ML experiment.",
        steps: [
            "Upload a UTF-8 CSV file using the dataset upload section.",
            "Use Preview to inspect sample records and Profile to review column statistics and data quality.",
            "Select Prepare to configure preprocessing and generate train/test datasets.",
            "Use Apply to reuse a saved fitted preprocessing pipeline on another dataset.",
        ],
    },

    lineage: {
        heading: "Exploring dataset lineage",
        description: "Follow the recorded relationships between data, experiments and deployments.",
        steps: [
            "Select a source dataset from the dataset selector.",
            "Inspect its linked preprocessing run and generated train/test dataset IDs.",
            "Follow the matching training runs and MLflow model versions.",
            "Review deployments that can be linked to those training artifacts.",
        ],
    },

    training: {
        heading: "Training models",
        description: "Create and evaluate experiments using prepared datasets.",
        steps: [
            "Select a preprocessing run that contains a saved fitted pipeline.",
            "Choose the candidate algorithms and configure cross-validation.",
            "Select the evaluation metric and submit the training experiment.",
            "Follow its status and results in Training History. Open MLflow to inspect experiment details.",
        ],
    },

    registry: {
        heading: "Managing the model registry",
        description: "Register trained models and manage their versions for inference and deployment.",
        steps: [
            "Select a completed training experiment in the registration section.",
            "Register its best model with a model name and optional description.",
            "Select a registered model to inspect versions, metrics and aliases.",
            "Manage version lifecycle and use the inference section to test predictions.",
        ],
    },

    deployments: {
        heading: "Deploying models",
        description: "Create and manage isolated serving instances for registered model versions.",
        steps: [
            "Choose a registered model version that is ready for deployment.",
            "Set a deployment name, environment and resource profile.",
            "Create the deployment and use its lifecycle controls to start, restart or stop it.",
            "Open deployment details to inspect health, metrics, logs and predictions.",
        ],
    },

    monitoring: {
        heading: "Monitoring model behaviour",
        description: "Configure reference data and inspect feature and prediction distribution drift.",
        steps: [
            "Select a registered model and version.",
            "Create a reference baseline when the selected version does not have one.",
            "Choose the monitoring window and run drift analysis.",
            "Review drift summaries, feature-level results and historical reports.",
        ],
    },
};

export default function WorkspaceHowToUse({
    activeView,
}: {
    activeView: WorkspaceView;
}) {
    const [open, setOpen] = useState(false);

    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;

        function handleOutsideClick(event: PointerEvent) {
            const target = event.target;

            if (
                target instanceof Node &&
                !containerRef.current?.contains(target)
            ) {
                setOpen(false);
            }
        }

        function handleEscape(event: KeyboardEvent) {
            if (event.key === "Escape") {
                setOpen(false);
            }
        }

        document.addEventListener("pointerdown", handleOutsideClick);
        document.addEventListener("keydown", handleEscape);

        return () => {
            document.removeEventListener("pointerdown", handleOutsideClick);
            document.removeEventListener("keydown", handleEscape);
        };
    }, [open]);

    const guide = GUIDES[activeView];

    return (
        <div ref={containerRef} className="relative flex justify-end">

            <button
                type="button"
                onClick={() => setOpen((current) => !current)}
                aria-expanded={open}
                aria-controls="workspace-how-to-use"
                className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.025] px-3.5 py-2 text-xs font-semibold text-slate-300 transition hover:border-indigo-400/30 hover:bg-indigo-500/[0.06] hover:text-indigo-200"
            >
                <span className="grid size-5 place-items-center rounded-full border border-indigo-400/30 text-[10px] font-bold text-indigo-300">
                    ?
                </span>

                How to use

                <span
                    className={[
                        "text-[10px] text-slate-500 transition-transform",
                        open ? "rotate-180" : "",
                    ].join(" ")}
                >
                    ▾
                </span>
            </button>


            {open && (
                <div
                    id="workspace-how-to-use"
                    role="dialog"
                    aria-label={guide.heading}
                    className="absolute right-0 top-full z-50 mt-3 w-[min(420px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-white/10 bg-[#111925] text-left shadow-2xl shadow-black/40"
                >

                    <div className="border-b border-white/[0.07] px-5 py-4">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-300">
                                    QUICK GUIDE
                                </p>

                                <h3 className="mt-1.5 text-base font-semibold text-white">
                                    {guide.heading}
                                </h3>
                            </div>

                            <button
                                type="button"
                                onClick={() => setOpen(false)}
                                aria-label="Close guide"
                                className="grid size-7 shrink-0 place-items-center rounded-md text-slate-500 transition hover:bg-white/[0.06] hover:text-white"
                            >
                                ×
                            </button>
                        </div>

                        <p className="mt-2 text-xs leading-5 text-slate-400">
                            {guide.description}
                        </p>
                    </div>


                    <ol className="space-y-4 px-5 py-4">
                        {guide.steps.map((step, index) => (
                            <li
                                key={`${activeView}-${index}`}
                                className="flex gap-3"
                            >
                                <span className="grid size-6 shrink-0 place-items-center rounded-md border border-indigo-400/20 bg-indigo-500/[0.08] text-[10px] font-bold text-indigo-300">
                                    {String(index + 1).padStart(2, "0")}
                                </span>

                                <p className="pt-0.5 text-xs leading-5 text-slate-300">
                                    {step}
                                </p>
                            </li>
                        ))}
                    </ol>

                    <div className="border-t border-white/[0.07] px-5 py-3">
                        <p className="text-[10px] text-slate-600">
                            ModelOps workspace guide
                        </p>
                    </div>
                </div>
            )}
        </div>
    );
}