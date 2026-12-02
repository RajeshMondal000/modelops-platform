import {
    useCallback,
    useEffect,
    useState,
} from "react";

import {
    listTrainingRuns,
    type TrainingRun,
} from "../services/training";

import {
    deleteModelAlias,
    listRegisteredModels,
    predictWithModel,
    registerModel,
    setModelAlias,
    type PredictionResponse,
    type RegisteredModel,
    archiveRegisteredModelVersion,
    restoreRegisteredModelVersion,
    deleteRegisteredModelVersion,
    deleteEmptyRegisteredModel,
} from "../services/registry";

import WorkspaceSectionCard from "./WorkspaceSectionCard";

function getErrorMessage(error: unknown): string {

    return error instanceof Error
        ? error.message
        : "An unexpected error occurred.";
}


function formatDate(timestamp: number): string {

    if (!timestamp) return "—";

    return new Date(timestamp).toLocaleString();
}


function formatModelName(value: string): string {

    return value
        .replaceAll("_", " ")
        .replaceAll("-", " ")
        .replace(/\b\w/g, (character) => character.toUpperCase());
}


function formatMetric(
    metric: string,
    value: number,
): string {

    const percentageMetrics = [
        "accuracy",
        "precision_weighted",
        "recall_weighted",
        "f1_weighted",
    ];

    if (percentageMetrics.includes(metric)) {
        return `${(value * 100).toFixed(2)}%`;
    }

    return value.toLocaleString(
        undefined,
        {
            maximumFractionDigits: 4,
        },
    );
}


function parseMetrics(
    value: string | undefined,
): Record<string, number> | null {

    if (!value) return null;

    try {

        const parsed: unknown = JSON.parse(value);

        if (
            typeof parsed !== "object" ||
            parsed === null ||
            Array.isArray(parsed)
        ) {
            return null;
        }

        const result: Record<string, number> = {};

        for (const [key, item] of Object.entries(parsed)) {

            if (
                typeof item === "number" &&
                Number.isFinite(item)
            ) {
                result[key] = item;
            }

        }

        return result;

    } catch {

        return null;

    }
}

interface MetricSummary {
    mean: number;
    std: number;
}


function parseMetricSummaries(
    value: string | undefined,
): Record<string, MetricSummary> | null {

    if (!value) return null;

    try {

        const parsed: unknown = JSON.parse(value);

        if (
            typeof parsed !== "object" ||
            parsed === null ||
            Array.isArray(parsed)
        ) {
            return null;
        }

        const result: Record<string, MetricSummary> = {};

        for (const [key, item] of Object.entries(parsed)) {

            if (
                typeof item === "object" &&
                item !== null &&
                "mean" in item &&
                "std" in item &&
                typeof item.mean === "number" &&
                typeof item.std === "number"
            ) {
                result[key] = {
                    mean: item.mean,
                    std: item.std,
                };
            }

        }

        return result;

    } catch {

        return null;

    }
}


function getRegisteredTrainingIds(
    models: RegisteredModel[],
): Set<string> {

    const ids = new Set<string>();

    for (const model of models) {

        for (const version of model.versions) {

            const trainingRunId =
                version.tags["modelops.training_run_id"];

            if (trainingRunId) {
                ids.add(trainingRunId);
            }

        }

    }

    return ids;
}


function StatusBadge({ status }: { status: string }) {

    const styles: Record<string, string> = {
        READY: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
        PENDING: "border-amber-400/20 bg-amber-400/10 text-amber-300",
        FAILED_REGISTRATION: "border-red-400/20 bg-red-400/10 text-red-300",
        COMPLETED: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
    };

    return (
        <span
            className={`inline-flex rounded-full border px-3 py-1 text-[11px] font-semibold tracking-wide ${styles[status] ??
                "border-white/10 bg-white/5 text-slate-400"
                }`}
        >
            {status}
        </span>
    );
}


function MetricCard({
    label,
    value,
}: {
    label: string;
    value: string;
}) {

    return (
        <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

            <p className="text-xs text-slate-500">
                {label}
            </p>

            <p className="mt-2 text-xl font-bold tabular-nums text-slate-100">
                {value}
            </p>

        </div>
    );
}


export default function ModelRegistryWorkspace() {

    // -----------------------------------
    // REGISTRY DATA
    // -----------------------------------

    const [models, setModels] = useState<RegisteredModel[]>([]);

    const [trainingRuns, setTrainingRuns] = useState<TrainingRun[]>([]);

    const [loading, setLoading] = useState(true);

    const [selectedModelName, setSelectedModelName] = useState("");

    const [selectedVersion, setSelectedVersion] = useState("");


    // -----------------------------------
    // MODEL REGISTRATION
    // -----------------------------------

    const [registrationRunId, setRegistrationRunId] =
        useState("");

    const [registrationName, setRegistrationName] =
        useState("");

    const [registrationDescription, setRegistrationDescription] =
        useState("");

    const [registering, setRegistering] = useState(false);


    // -----------------------------------
    // ALIAS MANAGEMENT
    // -----------------------------------

    const [aliasName, setAliasName] = useState("champion");

    const [aliasBusy, setAliasBusy] = useState(false);

    const [lifecycleBusy, setLifecycleBusy] = useState(false);


    // -----------------------------------
    // INFERENCE
    // -----------------------------------

    const [inferenceMode, setInferenceMode] =
        useState<"alias" | "version">("alias");

    const [inferenceAlias, setInferenceAlias] =
        useState("champion");

    const [recordsText, setRecordsText] = useState("");

    const [predicting, setPredicting] = useState(false);

    const [predictionResult, setPredictionResult] =
        useState<PredictionResponse | null>(null);


    // -----------------------------------
    // FEEDBACK
    // -----------------------------------

    const [error, setError] = useState<string | null>(null);

    const [notice, setNotice] = useState<string | null>(null);


    // ===================================
    // LOAD REGISTRY AND TRAINING HISTORY
    // ===================================

    // This function only fetches and returns data.
    // It does not modify React state.
    const fetchWorkspace = useCallback(async () => {

        const [registryResult, trainingResult] =
            await Promise.all([
                listRegisteredModels(),
                listTrainingRuns(0, 100),
            ]);

        return {
            models: registryResult.items,
            trainingRuns: trainingResult.items,
        };

    }, []);


    // Initial workspace loading.
    useEffect(() => {

        let cancelled = false;

        async function loadWorkspace() {

            try {

                const result = await fetchWorkspace();

                if (cancelled) return;

                setModels(result.models);
                setTrainingRuns(result.trainingRuns);
                setError(null);

            } catch (err) {

                if (!cancelled) {
                    setError(getErrorMessage(err));
                }

            } finally {

                if (!cancelled) {
                    setLoading(false);
                }

            }
        }

        void loadWorkspace();

        return () => {
            cancelled = true;
        };

    }, [fetchWorkspace]);


    // Manual refresh, initiated by a user interaction.
    async function handleRefreshWorkspace() {

        setLoading(true);
        setError(null);

        try {

            const result = await fetchWorkspace();

            setModels(result.models);
            setTrainingRuns(result.trainingRuns);

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setLoading(false);

        }
    }


    // ===================================
    // DERIVED DATA
    // ===================================

    const registeredTrainingIds =
        getRegisteredTrainingIds(models);


    const availableTrainingRuns = trainingRuns.filter(
        (run) =>
            run.status === "completed" &&
            Boolean(run.model_uri) &&
            !registeredTrainingIds.has(run.id),
    );


    const activeModel =
        models.find(
            (model) => model.name === selectedModelName,
        ) ?? models[0] ?? null;


    const aliasEntries = activeModel
        ? Object.entries(activeModel.aliases ?? {})
        : [];


    const defaultVersion = activeModel
        ? (
            activeModel.versions.find(
                (version) =>
                    version.version === activeModel.aliases?.champion,
            ) ??
            activeModel.versions[0] ??
            null
        )
        : null;


    const activeVersion = activeModel
        ? (
            activeModel.versions.find(
                (version) => version.version === selectedVersion,
            ) ??
            defaultVersion
        )
        : null;

    const activeVersionArchived =
        activeVersion?.tags["modelops.lifecycle_status"] === "archived";


    const activeVersionAliases = (
        activeModel && activeVersion
            ? Object.entries(activeModel.aliases ?? {})
                .filter(([, version]) => version === activeVersion.version)
                .map(([alias]) => alias)
            : []
    );


    const inferenceAliasOptions = aliasEntries.filter(
        ([, version]) =>
            activeModel?.versions.some(
                (item) => item.version === version,
            ),
    );


    const selectedInferenceAlias =
        inferenceAliasOptions.find(
            ([alias]) => alias === inferenceAlias,
        )?.[0] ??
        inferenceAliasOptions.find(
            ([alias]) => alias === "champion",
        )?.[0] ??
        inferenceAliasOptions[0]?.[0] ??
        "";


    const selectedTrainingRun =
        availableTrainingRuns.find(
            (run) => run.id === registrationRunId,
        ) ??
        availableTrainingRuns[0] ??
        null;


    const testMetrics = parseMetrics(
        activeVersion?.tags["modelops.test_metrics"],
    );


    const cvMetrics = parseMetricSummaries(
        activeVersion?.tags["modelops.cv_metrics"],
    );


    // ===================================
    // REGISTER MODEL
    // ===================================

    async function handleRegisterModel() {

        if (!selectedTrainingRun) {
            setError("Select a completed training run.");
            return;
        }

        if (!registrationName.trim()) {
            setError("Enter a registered model name.");
            return;
        }

        setRegistering(true);
        setError(null);
        setNotice(null);

        try {

            const registered = await registerModel({
                training_run_id: selectedTrainingRun.id,
                name: registrationName.trim(),
                description: registrationDescription.trim() || undefined,
            });

            setSelectedModelName(registered.name);
            setSelectedVersion(registered.version);
            setPredictionResult(null);

            setNotice(
                `${registered.name} version ${registered.version} registered successfully.`,
            );

            await handleRefreshWorkspace();

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setRegistering(false);

        }
    }


    // ===================================
    // SET MODEL ALIAS
    // ===================================

    async function handleSetAlias() {

        if (
            activeVersion?.tags["modelops.lifecycle_status"] === "archived"
        ) {
            setError("Restore this version before assigning an alias.");
            return;
        }

        if (!activeModel || !activeVersion) {
            setError("Select a registered model version first.");
            return;
        }

        if (!aliasName.trim()) {
            setError("Enter an alias name.");
            return;
        }

        setAliasBusy(true);
        setError(null);
        setNotice(null);

        try {

            await setModelAlias(
                activeModel.name,
                Number(activeVersion.version),
                aliasName.trim(),
            );

            setNotice(
                `Alias "${aliasName.trim()}" now points to ${activeModel.name} version ${activeVersion.version}.`,
            );

            await handleRefreshWorkspace();

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setAliasBusy(false);

        }
    }


    // ===================================
    // DELETE MODEL ALIAS
    // ===================================

    async function handleDeleteAlias(alias: string) {

        if (!activeModel) return;

        const confirmed = window.confirm(
            `Remove the "${alias}" alias from ${activeModel.name}?`,
        );

        if (!confirmed) return;

        setAliasBusy(true);
        setError(null);
        setNotice(null);

        try {

            await deleteModelAlias(
                activeModel.name,
                alias,
            );

            setNotice(
                `Alias "${alias}" was removed.`,
            );

            await handleRefreshWorkspace();

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setAliasBusy(false);

        }
    }

    async function handleArchiveVersion() {

        if (!activeModel || !activeVersion) return;

        if (activeVersionAliases.length > 0) {
            setError(
                "Remove all aliases from this version before archiving it.",
            );
            return;
        }

        const confirmed = window.confirm(
            `Archive ${activeModel.name} version ${activeVersion.version}?\n\n` +
            "This version will no longer be available for inference or monitoring. " +
            "You can restore it later.",
        );

        if (!confirmed) return;

        setLifecycleBusy(true);
        setError(null);
        setNotice(null);

        try {

            await archiveRegisteredModelVersion(
                activeModel.name,
                Number(activeVersion.version),
            );

            setNotice(
                `${activeModel.name} version ${activeVersion.version} archived.`,
            );

            await handleRefreshWorkspace();

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setLifecycleBusy(false);

        }
    }


    async function handleRestoreVersion() {

        if (!activeModel || !activeVersion) return;

        setLifecycleBusy(true);
        setError(null);
        setNotice(null);

        try {

            await restoreRegisteredModelVersion(
                activeModel.name,
                Number(activeVersion.version),
            );

            setNotice(
                `${activeModel.name} version ${activeVersion.version} restored.`,
            );

            await handleRefreshWorkspace();

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setLifecycleBusy(false);

        }
    }


    async function handleDeleteVersion() {

        if (!activeModel || !activeVersion) return;

        if (!activeVersionArchived) {
            setError("Archive the version before permanently deleting it.");
            return;
        }

        const confirmed = window.confirm(
            `Permanently delete ${activeModel.name} version ${activeVersion.version}?\n\n` +
            "This operation cannot be undone. Monitoring reports and inference " +
            "telemetry must be cleared first.",
        );

        if (!confirmed) return;

        setLifecycleBusy(true);
        setError(null);
        setNotice(null);

        try {

            await deleteRegisteredModelVersion(
                activeModel.name,
                Number(activeVersion.version),
            );

            setSelectedVersion("");
            setPredictionResult(null);

            setNotice(
                `${activeModel.name} version ${activeVersion.version} permanently deleted.`,
            );

            await handleRefreshWorkspace();

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setLifecycleBusy(false);

        }
    }


    async function handleDeleteEmptyModel(modelName: string) {

        const confirmed = window.confirm(
            `Permanently delete the empty registered model "${modelName}"?`,
        );

        if (!confirmed) return;

        setLifecycleBusy(true);
        setError(null);
        setNotice(null);

        try {

            await deleteEmptyRegisteredModel(modelName);

            if (selectedModelName === modelName) {
                setSelectedModelName("");
                setSelectedVersion("");
            }

            setNotice(
                `Registered model "${modelName}" deleted.`,
            );

            await handleRefreshWorkspace();

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setLifecycleBusy(false);

        }
    }


    // ===================================
    // RUN INFERENCE
    // ===================================

    async function handlePredict() {

        if (!activeModel || !activeVersion) {
            setError("Select a registered model first.");
            return;
        }

        setError(null);
        setNotice(null);
        setPredictionResult(null);

        let parsedRecords: unknown;

        try {

            parsedRecords = JSON.parse(recordsText);

        } catch {

            setError(
                "Invalid JSON. Check the prediction records and try again.",
            );

            return;
        }

        if (
            !Array.isArray(parsedRecords) ||
            parsedRecords.length === 0 ||
            parsedRecords.length > 500 ||
            !parsedRecords.every(
                (item) =>
                    typeof item === "object" &&
                    item !== null &&
                    !Array.isArray(item),
            )
        ) {

            setError(
                "Provide a JSON array containing 1 to 500 record objects.",
            );

            return;
        }

        const records =
            parsedRecords as Record<string, unknown>[];


        setPredicting(true);

        try {

            const payload = inferenceMode === "alias" &&
                selectedInferenceAlias
                ? {
                    records,
                    alias: selectedInferenceAlias,
                } as const
                : {
                    records,
                    version: Number(activeVersion.version),
                } as const;


            const result = await predictWithModel(
                activeModel.name,
                payload,
            );

            setPredictionResult(result);

            setNotice(
                `Generated ${result.rows_predicted} prediction(s) using ${result.model_name} version ${result.version}.`,
            );

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setPredicting(false);

        }
    }


    // ===================================
    // RENDER
    // ===================================

    return (

        <section className="space-y-8">

            {/* HEADER */}

            <WorkspaceSectionCard
                eyebrow="MODEL LIFECYCLE"
                title="Model registry and inference"
                description="Register completed training experiments, manage model versions and aliases, control version lifecycle operations, and generate predictions using registered models."
                imageSrc="/images/modelops-registry.webp"
                imageAlt="Registered machine learning models and version management"
            />


            {/* FEEDBACK */}

            {error && (

                <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-4">

                    <p className="text-sm font-semibold text-red-400">
                        Operation failed
                    </p>

                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-400">
                        {error}
                    </p>

                </div>

            )}


            {notice && (

                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">

                    <p className="text-sm text-emerald-400">
                        {notice}
                    </p>

                </div>

            )}


            {/* OVERVIEW */}

            <div className="grid gap-4 sm:grid-cols-3">

                <MetricCard
                    label="Registered models"
                    value={models.length.toString()}
                />

                <MetricCard
                    label="Total versions"
                    value={models.reduce(
                        (total, model) =>
                            total + model.versions.length,
                        0,
                    ).toString()}
                />

                <MetricCard
                    label="Ready to register"
                    value={availableTrainingRuns.length.toString()}
                />

            </div>


            {/* REGISTRATION */}

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6">

                <div className="mb-6">

                    <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                        Model Registration
                    </p>

                    <h3 className="mt-2 text-lg font-semibold">
                        Register a trained model
                    </h3>

                    <p className="mt-1 text-sm text-slate-500">
                        Select a completed training experiment and add its
                        best model to the MLflow Model Registry.
                    </p>

                </div>


                {availableTrainingRuns.length === 0 ? (

                    <div className="rounded-lg border border-white/10 bg-[#080b12] p-5">

                        <p className="text-sm font-medium text-slate-300">
                            No unregistered completed experiments
                        </p>

                        <p className="mt-2 text-xs leading-5 text-slate-500">
                            Complete a training experiment first, or refresh
                            the registry if a model was registered elsewhere.
                        </p>

                    </div>

                ) : (

                    <div className="grid gap-5 lg:grid-cols-2">

                        <div className="space-y-4">

                            <div>

                                <label
                                    htmlFor="registration-run"
                                    className="text-sm font-medium text-slate-300"
                                >
                                    Completed training run
                                </label>

                                <select
                                    id="registration-run"
                                    value={selectedTrainingRun?.id ?? ""}
                                    onChange={(event) =>
                                        setRegistrationRunId(event.target.value)
                                    }
                                    className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 text-sm text-slate-200 outline-none focus:border-indigo-400"
                                >

                                    {availableTrainingRuns.map((run) => (

                                        <option
                                            key={run.id}
                                            value={run.id}
                                        >
                                            {formatModelName(
                                                run.best_model_name ?? "Unknown model",
                                            )}
                                            {" · "}
                                            {run.id.slice(0, 12)}
                                        </option>

                                    ))}

                                </select>

                            </div>


                            {selectedTrainingRun && (

                                <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

                                    <div className="flex items-center justify-between gap-3">

                                        <p className="text-xs text-slate-500">
                                            Training experiment
                                        </p>

                                        <StatusBadge status="READY" />

                                    </div>

                                    <p className="mt-2 break-all font-mono text-xs text-slate-400">
                                        {selectedTrainingRun.id}
                                    </p>

                                    <div className="mt-4 grid grid-cols-2 gap-3">

                                        <div>
                                            <p className="text-xs text-slate-500">
                                                Best model
                                            </p>
                                            <p className="mt-1 text-sm text-slate-200">
                                                {formatModelName(
                                                    selectedTrainingRun.best_model_name ?? "—",
                                                )}
                                            </p>
                                        </div>

                                        <div>
                                            <p className="text-xs text-slate-500">
                                                Features
                                            </p>
                                            <p className="mt-1 text-sm text-slate-200">
                                                {selectedTrainingRun.results?.feature_count ?? "—"}
                                            </p>
                                        </div>

                                    </div>

                                </div>

                            )}

                        </div>


                        <div className="space-y-4">

                            <div>

                                <label
                                    htmlFor="registry-model-name"
                                    className="text-sm font-medium text-slate-300"
                                >
                                    Registered model name
                                </label>

                                <input
                                    id="registry-model-name"
                                    value={registrationName}
                                    onChange={(event) =>
                                        setRegistrationName(event.target.value)
                                    }
                                    placeholder="e.g. customer-churn"
                                    maxLength={128}
                                    className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-400"
                                />

                            </div>


                            <div>

                                <label
                                    htmlFor="registry-description"
                                    className="text-sm font-medium text-slate-300"
                                >
                                    Description (optional)
                                </label>

                                <textarea
                                    id="registry-description"
                                    value={registrationDescription}
                                    onChange={(event) =>
                                        setRegistrationDescription(event.target.value)
                                    }
                                    rows={3}
                                    maxLength={2000}
                                    placeholder="Describe the model and its intended use."
                                    className="mt-2 w-full resize-y rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-400"
                                />

                            </div>


                            <button
                                onClick={handleRegisterModel}
                                disabled={
                                    registering ||
                                    !selectedTrainingRun ||
                                    !registrationName.trim()
                                }
                                className="w-full rounded-lg bg-indigo-500 px-5 py-3 font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                                {registering
                                    ? "Registering model..."
                                    : "Register Model Version"}
                            </button>

                        </div>

                    </div>

                )}

            </div>


            {/* REGISTERED MODEL LIST */}

            <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">

                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 p-6">

                    <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                            Model Catalog
                        </p>

                        <h3 className="mt-2 text-lg font-semibold">
                            Registered models
                        </h3>

                        <p className="mt-1 text-sm text-slate-500">
                            Select a model to inspect its versions, metrics and aliases.
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={() => void handleRefreshWorkspace()}
                        disabled={loading}
                        className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
                    >
                        {loading ? "Refreshing..." : "Refresh registry"}
                    </button>

                </div>


                {loading && models.length === 0 ? (

                    <div className="p-10 text-center text-sm text-slate-500">
                        Loading model registry...
                    </div>

                ) : models.length === 0 ? (

                    <div className="p-12 text-center">

                        <p className="font-medium text-slate-300">
                            Registry is empty
                        </p>

                        <p className="mt-2 text-sm text-slate-500">
                            Register a completed training run to create your first model.
                        </p>

                    </div>

                ) : (

                    <div className="overflow-x-auto">

                        <table className="w-full min-w-[650px] text-left text-sm">

                            <thead className="bg-white/[0.035] text-xs uppercase tracking-wider text-slate-500">

                                <tr>
                                    <th className="px-6 py-4">Model</th>
                                    <th className="px-6 py-4">Versions</th>
                                    <th className="px-6 py-4">Aliases</th>
                                    <th className="px-6 py-4">Description</th>
                                    <th className="px-6 py-4">Action</th>
                                </tr>

                            </thead>


                            <tbody className="divide-y divide-white/5">

                                {models.map((model) => (

                                    <tr
                                        key={model.name}
                                        className={`transition ${activeModel?.name === model.name
                                            ? "bg-indigo-500/[0.05]"
                                            : "hover:bg-white/[0.02]"
                                            }`}
                                    >

                                        <td className="px-6 py-4">

                                            <p className="font-medium text-slate-200">
                                                {model.name}
                                            </p>

                                        </td>


                                        <td className="px-6 py-4 tabular-nums text-slate-300">
                                            {model.versions.length}
                                        </td>


                                        <td className="px-6 py-4">

                                            <div className="flex flex-wrap gap-1.5">

                                                {Object.entries(model.aliases ?? {}).length > 0
                                                    ? Object.entries(model.aliases).map(
                                                        ([alias, version]) => (
                                                            <span
                                                                key={alias}
                                                                className="rounded-md border border-emerald-400/20 bg-emerald-400/10 px-2 py-1 text-[11px] text-emerald-300"
                                                            >
                                                                {alias} · v{version}
                                                            </span>
                                                        ),
                                                    )
                                                    : <span className="text-xs text-slate-600">None</span>}

                                            </div>

                                        </td>


                                        <td className="max-w-xs px-6 py-4 text-xs text-slate-400">
                                            {model.description || "—"}
                                        </td>


                                        <td className="px-6 py-4">

                                            <button
                                                onClick={() => {
                                                    setSelectedModelName(model.name);
                                                    setSelectedVersion("");
                                                    setPredictionResult(null);
                                                }}
                                                className="rounded-md border border-indigo-400/20 px-3 py-2 text-xs font-medium text-indigo-300 transition hover:bg-indigo-500/10"
                                            >
                                                Inspect
                                            </button>

                                            {model.versions.length === 0 && (

                                                <button
                                                    onClick={() => void handleDeleteEmptyModel(model.name)}
                                                    disabled={lifecycleBusy}
                                                    className="ml-2 rounded-md border border-red-400/20 px-3 py-2 text-xs font-medium text-red-300 transition hover:bg-red-400/10 disabled:opacity-40"
                                                >
                                                    Delete Empty Model
                                                </button>

                                            )}

                                        </td>

                                    </tr>

                                ))}

                            </tbody>

                        </table>

                    </div>

                )}

            </div>


            {/* SELECTED MODEL DETAILS */}

            {activeModel && activeVersion && (

                <div className="space-y-6">

                    <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">

                        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 p-6">

                            <div>

                                <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                                    Selected Registered Model
                                </p>

                                <h3 className="mt-2 text-xl font-bold">
                                    {activeModel.name}
                                </h3>

                                <p className="mt-2 text-sm text-slate-400">
                                    {activeModel.description || "No description provided."}
                                </p>

                            </div>

                            <StatusBadge status={activeVersion.status} />

                        </div>


                        <div className="space-y-6 p-6">

                            {/* VERSION AND METADATA */}

                            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">

                                <div>

                                    <label
                                        htmlFor="selected-model-version"
                                        className="text-xs text-slate-500"
                                    >
                                        Model version
                                    </label>

                                    <select
                                        id="selected-model-version"
                                        value={activeVersion.version}
                                        onChange={(event) => {
                                            setSelectedVersion(event.target.value);
                                            setPredictionResult(null);
                                        }}
                                        className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-3 py-3 text-sm text-slate-200 outline-none focus:border-indigo-400"
                                    >

                                        {activeModel.versions.map((version) => (

                                            <option
                                                key={version.version}
                                                value={version.version}
                                            >
                                                Version {version.version} · {version.status}
                                            </option>

                                        ))}

                                    </select>

                                </div>


                                <MetricCard
                                    label="Task type"
                                    value={formatModelName(
                                        activeVersion.tags["modelops.task_type"] ?? "Unknown",
                                    )}
                                />


                                <MetricCard
                                    label="Best estimator"
                                    value={formatModelName(
                                        activeVersion.tags["modelops.best_model"] ?? "Unknown",
                                    )}
                                />


                                <MetricCard
                                    label="Feature count"
                                    value={
                                        activeVersion.tags["modelops.feature_count"] ?? "—"
                                    }
                                />

                            </div>


                            {/* VERSION DETAILS */}

                            <div className="grid gap-4 sm:grid-cols-2">

                                <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

                                    <p className="text-xs text-slate-500">
                                        Training run ID
                                    </p>

                                    <p className="mt-2 break-all font-mono text-xs text-slate-300">
                                        {activeVersion.tags["modelops.training_run_id"] ?? activeVersion.run_id}
                                    </p>

                                </div>


                                <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

                                    <p className="text-xs text-slate-500">
                                        Preprocessing run ID
                                    </p>

                                    <p className="mt-2 break-all font-mono text-xs text-slate-300">
                                        {activeVersion.tags["modelops.preprocessing_run_id"] ?? "—"}
                                    </p>

                                </div>


                                <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

                                    <p className="text-xs text-slate-500">
                                        Target column
                                    </p>

                                    <p className="mt-2 text-sm text-slate-200">
                                        {activeVersion.tags["modelops.target_column"] ?? "—"}
                                    </p>

                                </div>


                                <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

                                    <p className="text-xs text-slate-500">
                                        Registered
                                    </p>

                                    <p className="mt-2 text-sm text-slate-200">
                                        {formatDate(activeVersion.creation_timestamp)}
                                    </p>

                                </div>

                            </div>


                            {/* ALIASES */}

                            <div>

                                <div className="mb-3">

                                    <h4 className="font-semibold">
                                        Model aliases
                                    </h4>

                                    <p className="mt-1 text-xs text-slate-500">
                                        Aliases point to specific model versions.
                                        Moving an alias changes which version inference uses.
                                    </p>

                                </div>


                                <div className="flex flex-wrap gap-2">

                                    {aliasEntries.length > 0
                                        ? aliasEntries.map(([alias, version]) => (

                                            <div
                                                key={alias}
                                                className="flex items-center gap-2 rounded-lg border border-emerald-400/20 bg-emerald-400/[0.06] px-3 py-2"
                                            >

                                                <span className="text-xs font-semibold text-emerald-300">
                                                    {alias}
                                                </span>

                                                <span className="text-xs text-slate-400">
                                                    → v{version}
                                                </span>

                                                <button
                                                    onClick={() => void handleDeleteAlias(alias)}
                                                    disabled={aliasBusy}
                                                    title={`Remove ${alias} alias`}
                                                    className="ml-1 text-xs text-slate-500 transition hover:text-red-400 disabled:opacity-40"
                                                >
                                                    Remove
                                                </button>

                                            </div>

                                        ))
                                        : <p className="text-sm text-slate-500">
                                            No aliases assigned.
                                        </p>}

                                </div>


                                <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_auto]">

                                    <div>

                                        <label
                                            htmlFor="new-model-alias"
                                            className="text-sm font-medium text-slate-300"
                                        >
                                            Assign an alias to version {activeVersion.version}
                                        </label>

                                        <input
                                            id="new-model-alias"
                                            value={aliasName}
                                            onChange={(event) =>
                                                setAliasName(event.target.value)
                                            }
                                            maxLength={64}
                                            placeholder="e.g. champion"
                                            className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 text-sm text-slate-200 outline-none focus:border-indigo-400"
                                        />

                                    </div>


                                    <button
                                        onClick={handleSetAlias}
                                        disabled={aliasBusy || !aliasName.trim()}
                                        className="self-end rounded-lg border border-indigo-400/25 bg-indigo-500/10 px-5 py-3 text-sm font-semibold text-indigo-300 transition hover:bg-indigo-500/20 disabled:opacity-40"
                                    >
                                        {aliasBusy ? "Updating..." : "Set Alias"}
                                    </button>

                                </div>

                            </div>

                            {/* VERSION LIFECYCLE */}

                            <div className="rounded-xl border border-white/10 bg-white/[0.025] p-5">

                                <div className="flex flex-wrap items-start justify-between gap-4">

                                    <div>

                                        <h4 className="font-semibold text-slate-200">
                                            Version lifecycle
                                        </h4>

                                        <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">
                                            Archive a version to disable new inference and monitoring
                                            without losing its registry metadata. Permanent deletion
                                            requires its monitoring history and inference telemetry
                                            to be cleared first.
                                        </p>

                                        <p className="mt-3 text-xs text-slate-400">
                                            Current status:{" "}
                                            <span className={
                                                activeVersionArchived
                                                    ? "font-semibold text-amber-300"
                                                    : "font-semibold text-emerald-300"
                                            }>
                                                {activeVersionArchived ? "Archived" : "Active"}
                                            </span>
                                        </p>

                                        {activeVersionAliases.length > 0 && (
                                            <p className="mt-2 text-xs text-amber-300">
                                                Remove aliases before archiving:{" "}
                                                {activeVersionAliases.join(", ")}
                                            </p>
                                        )}

                                    </div>


                                    <div className="flex flex-wrap gap-2">

                                        {activeVersionArchived ? (

                                            <button
                                                onClick={() => void handleRestoreVersion()}
                                                disabled={lifecycleBusy}
                                                className="rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-4 py-2.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-400/20 disabled:opacity-40"
                                            >
                                                {lifecycleBusy ? "Processing..." : "Restore Version"}
                                            </button>

                                        ) : (

                                            <button
                                                onClick={() => void handleArchiveVersion()}
                                                disabled={
                                                    lifecycleBusy ||
                                                    activeVersionAliases.length > 0
                                                }
                                                className="rounded-lg border border-amber-400/25 bg-amber-400/10 px-4 py-2.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-400/20 disabled:opacity-40"
                                            >
                                                {lifecycleBusy ? "Processing..." : "Archive Version"}
                                            </button>

                                        )}


                                        <button
                                            onClick={() => void handleDeleteVersion()}
                                            disabled={
                                                lifecycleBusy ||
                                                !activeVersionArchived
                                            }
                                            className="rounded-lg border border-red-400/25 bg-red-400/10 px-4 py-2.5 text-xs font-semibold text-red-300 transition hover:bg-red-400/20 disabled:opacity-40"
                                        >
                                            Permanently Delete
                                        </button>

                                    </div>

                                </div>

                            </div>


                            {/* METRICS */}

                            <div className="grid gap-6 lg:grid-cols-2">

                                <div>

                                    <h4 className="mb-3 font-semibold">
                                        Held-out test metrics
                                    </h4>

                                    {testMetrics &&
                                        Object.keys(testMetrics).length > 0 ? (

                                        <div className="grid grid-cols-2 gap-3">

                                            {Object.entries(testMetrics).map(
                                                ([metric, value]) => (

                                                    <MetricCard
                                                        key={metric}
                                                        label={formatModelName(metric)}
                                                        value={formatMetric(metric, value)}
                                                    />

                                                ),
                                            )}

                                        </div>

                                    ) : (

                                        <p className="text-sm text-slate-500">
                                            No test metrics found.
                                        </p>

                                    )}

                                </div>


                                <div>

                                    <h4 className="mb-3 font-semibold">
                                        Cross-validation metrics
                                    </h4>

                                    {cvMetrics &&
                                        Object.keys(cvMetrics).length > 0 ? (

                                        <div className="grid grid-cols-2 gap-3">

                                            {Object.entries(cvMetrics).map(
                                                ([metric, value]) => (

                                                    <MetricCard
                                                        key={metric}
                                                        label={`${formatModelName(metric)} · mean`}
                                                        value={
                                                            `${formatMetric(metric, value.mean)} ± ${formatMetric(metric, value.std)}`
                                                        }
                                                    />

                                                ),
                                            )}

                                        </div>

                                    ) : (

                                        <p className="text-sm text-slate-500">
                                            No cross-validation metrics found.
                                        </p>

                                    )}

                                </div>

                            </div>

                        </div>

                    </div>


                    {/* INFERENCE WORKSPACE */}

                    <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">

                        <div className="border-b border-white/10 p-6">

                            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                                Model Serving
                            </p>

                            <h3 className="mt-2 text-lg font-semibold">
                                Generate predictions
                            </h3>

                            <p className="mt-1 text-sm text-slate-500">
                                Submit raw feature records. The local runtime
                                automatically loads this version's saved preprocessing
                                pipeline before generating predictions.
                            </p>

                        </div>


                        <div className="grid gap-6 p-6 lg:grid-cols-2">

                            <div className="space-y-5">

                                <div>

                                    <label
                                        htmlFor="inference-model-selector"
                                        className="text-sm font-medium text-slate-300"
                                    >
                                        Model selection
                                    </label>

                                    <select
                                        id="inference-model-selector"
                                        value={inferenceMode}
                                        onChange={(event) => {
                                            setInferenceMode(
                                                event.target.value as "alias" | "version",
                                            );
                                            setPredictionResult(null);
                                        }}
                                        className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 text-sm text-slate-200 outline-none focus:border-indigo-400"
                                    >

                                        <option
                                            value="alias"
                                            disabled={inferenceAliasOptions.length === 0}
                                        >
                                            Use model alias
                                        </option>

                                        <option value="version">
                                            Use fixed version
                                        </option>

                                    </select>

                                </div>


                                {inferenceMode === "alias" ? (

                                    <div>

                                        <label
                                            htmlFor="inference-alias"
                                            className="text-sm font-medium text-slate-300"
                                        >
                                            Model alias
                                        </label>

                                        <select
                                            id="inference-alias"
                                            value={selectedInferenceAlias}
                                            onChange={(event) => {
                                                setInferenceAlias(event.target.value);
                                                setPredictionResult(null);
                                            }}
                                            disabled={inferenceAliasOptions.length === 0}
                                            className="mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 text-sm text-slate-200 outline-none focus:border-indigo-400 disabled:opacity-40"
                                        >

                                            {inferenceAliasOptions.map(
                                                ([alias, version]) => (

                                                    <option
                                                        key={alias}
                                                        value={alias}
                                                    >
                                                        {alias} → version {version}
                                                    </option>

                                                ),
                                            )}

                                        </select>

                                        {inferenceAliasOptions.length === 0 && (
                                            <p className="mt-2 text-xs text-amber-400">
                                                No aliases are configured. Assign an alias
                                                or switch to fixed-version inference.
                                            </p>
                                        )}

                                    </div>

                                ) : (

                                    <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">

                                        <p className="text-xs text-slate-500">
                                            Fixed model version
                                        </p>

                                        <p className="mt-2 font-semibold text-slate-200">
                                            {activeModel.name} · version {activeVersion.version}
                                        </p>

                                        <p className="mt-1 text-xs text-slate-500">
                                            Inference will always use this version,
                                            even if the model alias is moved.
                                        </p>

                                    </div>

                                )}


                                <div>

                                    <div className="flex flex-wrap items-center justify-between gap-2">

                                        <label
                                            htmlFor="inference-records"
                                            className="text-sm font-medium text-slate-300"
                                        >
                                            Input records (JSON array)
                                        </label>

                                        <span className="text-xs text-slate-500">
                                            Maximum 500 records
                                        </span>

                                    </div>


                                    <textarea
                                        id="inference-records"
                                        value={recordsText}
                                        onChange={(event) =>
                                            setRecordsText(event.target.value)
                                        }
                                        rows={14}
                                        spellCheck={false}
                                        placeholder={`[
  {
    "feature_one": 10,
    "feature_two": "example",
    "feature_three": null
  }
]`}
                                        className="mt-2 w-full resize-y rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 font-mono text-xs leading-6 text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-400"
                                    />

                                    <p className="mt-2 text-xs leading-5 text-slate-500">
                                        Include the original input feature names used during
                                        preprocessing. Extra fields are ignored. The target
                                        column is not required.
                                    </p>

                                </div>


                                <button
                                    onClick={handlePredict}
                                    disabled={
                                        predicting ||
                                        !recordsText.trim() ||
                                        (
                                            inferenceMode === "alias" &&
                                            !selectedInferenceAlias
                                        )
                                    }
                                    className="w-full rounded-lg bg-indigo-500 px-5 py-3.5 font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    {predicting
                                        ? "Generating predictions..."
                                        : "Run Prediction"}
                                </button>

                            </div>


                            {/* PREDICTION RESULTS */}

                            <div className="min-w-0">

                                <div className="mb-4">

                                    <h4 className="font-semibold">
                                        Prediction results
                                    </h4>

                                    <p className="mt-1 text-xs text-slate-500">
                                        Model outputs and class probabilities.
                                    </p>

                                </div>


                                {!predictionResult && (

                                    <div className="flex min-h-72 items-center justify-center rounded-lg border border-dashed border-white/10 bg-[#080b12] p-8 text-center">

                                        <div>

                                            <p className="font-medium text-slate-400">
                                                No predictions yet
                                            </p>

                                            <p className="mt-2 text-xs leading-5 text-slate-600">
                                                Submit one or more records to see
                                                the model's predictions here.
                                            </p>

                                        </div>

                                    </div>

                                )}


                                {predictionResult && (

                                    <div className="space-y-4">

                                        <div className="grid grid-cols-2 gap-3">

                                            <MetricCard
                                                label="Rows predicted"
                                                value={predictionResult.rows_predicted.toString()}
                                            />

                                            <MetricCard
                                                label="Model version"
                                                value={predictionResult.version}
                                            />

                                        </div>


                                        <div className="rounded-lg border border-emerald-400/20 bg-emerald-400/[0.04] p-4">

                                            <p className="text-xs text-slate-500">
                                                Model used
                                            </p>

                                            <p className="mt-1 font-semibold text-emerald-300">
                                                {predictionResult.model_name}
                                            </p>

                                            <p className="mt-1 text-xs text-slate-400">
                                                {predictionResult.alias
                                                    ? `Alias: ${predictionResult.alias}`
                                                    : "Fixed version"}
                                                {" · "}
                                                {formatModelName(predictionResult.task_type)}
                                            </p>

                                        </div>


                                        <div className="max-h-[520px] space-y-3 overflow-y-auto">

                                            {predictionResult.predictions.map(
                                                (item, index) => (

                                                    <div
                                                        key={index}
                                                        className="rounded-lg border border-white/10 bg-[#080b12] p-4"
                                                    >

                                                        <div className="flex items-center justify-between gap-3">

                                                            <p className="text-xs font-semibold text-slate-500">
                                                                Record {index + 1}
                                                            </p>

                                                            <span className="rounded-md border border-indigo-400/20 bg-indigo-400/10 px-3 py-1.5 text-sm font-bold text-indigo-300">
                                                                {String(item.prediction)}
                                                            </span>

                                                        </div>


                                                        {item.probabilities && (

                                                            <div className="mt-4 space-y-3">

                                                                <p className="text-xs font-medium text-slate-500">
                                                                    Class probabilities
                                                                </p>

                                                                {Object.entries(item.probabilities).map(
                                                                    ([className, probability]) => (

                                                                        <div key={className}>

                                                                            <div className="mb-1 flex justify-between text-xs">

                                                                                <span className="text-slate-400">
                                                                                    Class {className}
                                                                                </span>

                                                                                <span className="tabular-nums text-slate-300">
                                                                                    {(probability * 100).toFixed(2)}%
                                                                                </span>

                                                                            </div>


                                                                            <div className="h-1.5 overflow-hidden rounded-full bg-white/10">

                                                                                <div
                                                                                    className="h-full rounded-full bg-indigo-400"
                                                                                    style={{
                                                                                        width: `${Math.max(0, Math.min(100, probability * 100))}%`,
                                                                                    }}
                                                                                />

                                                                            </div>

                                                                        </div>

                                                                    ),
                                                                )}

                                                            </div>

                                                        )}

                                                    </div>

                                                ),
                                            )}

                                        </div>


                                        <button
                                            onClick={() =>
                                                void navigator.clipboard.writeText(
                                                    JSON.stringify(
                                                        predictionResult,
                                                        null,
                                                        2,
                                                    ),
                                                )
                                            }
                                            className="w-full rounded-lg border border-white/10 px-4 py-2.5 text-sm text-slate-300 transition hover:bg-white/5"
                                        >
                                            Copy JSON response
                                        </button>

                                    </div>

                                )}

                            </div>

                        </div>

                    </div>

                </div>

            )}

        </section>

    );

}