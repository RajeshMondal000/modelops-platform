
import { useEffect, useState } from "react";

import type { Dataset } from "../services/datasets";

import {
    listPreprocessingRuns,
    applySavedPipeline,
    type PreprocessingRun,
    type PipelineTransformResponse,
} from "../services/preprocessing";


interface Props {
    dataset: Dataset;
    onClose: () => void;
    onCompleted: () => void | Promise<void>;
}


function getErrorMessage(error: unknown): string {

    return error instanceof Error
        ? error.message
        : "Unable to apply the preprocessing pipeline.";
}


function hasSavedArtifact(run: PreprocessingRun): boolean {

    const artifact = run.config.preprocessor_artifact;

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


function ApplyPipelinePanel({
    dataset,
    onClose,
    onCompleted,
}: Props) {

    const [runs, setRuns] = useState<PreprocessingRun[]>([]);

    const [selectedRunId, setSelectedRunId] = useState("");

    const [loadingRuns, setLoadingRuns] = useState(true);

    const [applying, setApplying] = useState(false);

    const [error, setError] = useState<string | null>(null);

    const [result, setResult] =
        useState<PipelineTransformResponse | null>(null);


    useEffect(() => {

        let active = true;

        async function loadRuns() {

            setLoadingRuns(true);
            setError(null);

            try {

                const response = await listPreprocessingRuns();

                const usableRuns = response.items.filter(
                    hasSavedArtifact,
                );

                if (!active) return;

                setRuns(usableRuns);

                setSelectedRunId(
                    usableRuns[0]?.id ?? "",
                );

            } catch (err) {

                if (active) {
                    setError(getErrorMessage(err));
                }

            } finally {

                if (active) {
                    setLoadingRuns(false);
                }

            }
        }

        void loadRuns();

        return () => {
            active = false;
        };

    }, []);


    async function handleApply() {

        if (!selectedRunId) {
            setError("Select a saved preprocessing pipeline.");
            return;
        }

        setApplying(true);
        setError(null);
        setResult(null);

        try {

            const transformed = await applySavedPipeline(
                selectedRunId,
                dataset.id,
            );

            setResult(transformed);

            await onCompleted();

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setApplying(false);

        }
    }


    const inputClass =
        "mt-3 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 text-sm text-slate-200 outline-none focus:border-indigo-400";


    return (

        <section className="overflow-hidden rounded-xl border border-purple-400/20 bg-white/[0.03]">

            {/* HEADER */}

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-6">

                <div>

                    <p className="text-xs font-semibold uppercase tracking-wider text-purple-400">
                        Reusable Preprocessing
                    </p>

                    <h3 className="mt-2 text-xl font-semibold">
                        Apply Saved Pipeline
                    </h3>

                    <p className="mt-1 text-sm text-slate-500">
                        Input dataset: {dataset.filename}
                    </p>

                </div>

                <button
                    onClick={onClose}
                    disabled={applying}
                    className="rounded-lg border border-white/10 px-4 py-2 text-sm text-slate-400 transition hover:bg-white/5 disabled:opacity-40"
                >
                    Close
                </button>

            </div>


            <div className="space-y-6 p-6">

                <div>

                    <h4 className="font-semibold">
                        Select a saved pipeline
                    </h4>

                    <p className="mt-1 text-xs leading-5 text-slate-500">
                        Choose a preprocessing run whose fitted
                        imputation, scaling and encoding parameters
                        should be reused.
                    </p>


                    {loadingRuns ? (

                        <div className="mt-5 rounded-lg border border-white/10 p-5 text-sm text-slate-500">
                            Loading saved pipelines...
                        </div>

                    ) : runs.length === 0 ? (

                        <div className="mt-5 rounded-lg border border-amber-500/20 bg-amber-500/5 p-5">

                            <p className="text-sm font-semibold text-amber-400">
                                No reusable pipelines found
                            </p>

                            <p className="mt-2 text-xs leading-5 text-slate-400">
                                First select a dataset and use Prepare
                                to create a preprocessing run with a
                                saved fitted pipeline.
                            </p>

                        </div>

                    ) : (

                        <select
                            value={selectedRunId}
                            onChange={(event) =>
                                setSelectedRunId(event.target.value)
                            }
                            className={inputClass}
                        >

                            {runs.map((run) => (

                                <option
                                    key={run.id}
                                    value={run.id}
                                >
                                    {run.target_column} · {run.task_type}
                                    {" · "}
                                    {new Date(run.created_at).toLocaleString()}
                                    {" · "}
                                    {run.id.slice(0, 8)}
                                </option>

                            ))}

                        </select>

                    )}

                </div>


                {selectedRunId && runs.length > 0 && (

                    <div className="rounded-lg border border-white/10 bg-[#080b12] p-5">

                        {(() => {

                            const run = runs.find(
                                (item) => item.id === selectedRunId,
                            );

                            if (!run) return null;

                            return (

                                <div className="space-y-2 text-sm">

                                    <p>
                                        <span className="text-slate-500">
                                            Target:
                                        </span>{" "}
                                        <span className="text-slate-200">
                                            {run.target_column}
                                        </span>
                                    </p>

                                    <p>
                                        <span className="text-slate-500">
                                            Task:
                                        </span>{" "}
                                        <span className="text-slate-200">
                                            {run.task_type}
                                        </span>
                                    </p>

                                    <p>
                                        <span className="text-slate-500">
                                            Training rows:
                                        </span>{" "}
                                        <span className="text-slate-200">
                                            {run.train_rows.toLocaleString()}
                                        </span>
                                    </p>

                                    <p>
                                        <span className="text-slate-500">
                                            Test rows:
                                        </span>{" "}
                                        <span className="text-slate-200">
                                            {run.test_rows.toLocaleString()}
                                        </span>
                                    </p>

                                    <p className="break-all text-xs text-slate-500">
                                        Run ID: {run.id}
                                    </p>

                                </div>

                            );

                        })()}

                    </div>

                )}


                {error && (

                    <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-4 text-sm text-red-400">
                        {error}
                    </div>

                )}


                <div className="border-t border-white/10 pt-5">

                    <p className="mb-4 text-xs leading-5 text-slate-500">
                        The saved transformer will be used without
                        refitting. Extra input columns are ignored.
                        Every required feature column must be present.
                    </p>

                    <button
                        onClick={handleApply}
                        disabled={
                            applying ||
                            loadingRuns ||
                            runs.length === 0 ||
                            !selectedRunId
                        }
                        className="w-full rounded-lg bg-purple-500 px-5 py-3 font-semibold text-white transition hover:bg-purple-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        {applying
                            ? "Applying Saved Pipeline..."
                            : "Apply Pipeline"}
                    </button>

                </div>


                {result && (

                    <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-5">

                        <p className="font-semibold text-emerald-400">
                            Pipeline applied successfully.
                        </p>

                        <div className="mt-4 space-y-2 text-sm text-slate-400">

                            <p>
                                Rows transformed:{" "}
                                {result.rows_transformed.toLocaleString()}
                            </p>

                            <p>
                                Output dataset:{" "}
                                {result.transformed_dataset.filename}
                            </p>

                            <p>
                                Output columns:{" "}
                                {result.transformed_dataset.columns.length}
                            </p>

                        </div>

                        <p className="mt-4 break-all text-xs text-slate-500">
                            New dataset ID: {result.transformed_dataset.id}
                        </p>

                        <p className="mt-3 text-xs text-emerald-400">
                            The transformed dataset is now available in
                            the dataset table.
                        </p>

                    </div>

                )}

            </div>

        </section>

    );
}


export default ApplyPipelinePanel;
