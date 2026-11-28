
import { useState } from "react";

import type { Dataset } from "../services/datasets";

import {
    runPreprocessing,
    type ColumnRole,
    type PreprocessingTask,
    type PreprocessingRun,
    type PreprocessingRequest,
} from "../services/preprocessing";


interface Props {
    dataset: Dataset;
    onClose: () => void;
    onCompleted: () => void | Promise<void>;
}


function getErrorMessage(error: unknown): string {
    return error instanceof Error
        ? error.message
        : "Preprocessing failed.";
}


export default function PreprocessingPanel({
    dataset,
    onClose,
    onCompleted,
}: Props) {

    const [targetColumn, setTargetColumn] = useState(
        dataset.columns.includes("Survived")
            ? "Survived"
            : dataset.columns[0] ?? "",
    );

    const [taskType, setTaskType] =
        useState<PreprocessingTask>("classification");

    const [testSize, setTestSize] = useState("0.2");

    const [randomState, setRandomState] = useState("42");

    const [numericImputation, setNumericImputation] =
        useState<"mean" | "median" | "constant">("median");

    const [categoricalImputation, setCategoricalImputation] =
        useState<"most_frequent" | "constant">("most_frequent");

    const [categoricalFill, setCategoricalFill] =
        useState("Missing");

    const [scaling, setScaling] =
        useState<"none" | "standard" | "minmax" | "robust">("standard");

    const [dropDuplicates, setDropDuplicates] = useState(true);

    const [maxCategories, setMaxCategories] = useState("50");

    const [roles, setRoles] = useState<Record<string, ColumnRole>>({});

    const [running, setRunning] = useState(false);

    const [error, setError] = useState<string | null>(null);

    const [result, setResult] = useState<PreprocessingRun | null>(null);


    function updateRole(
        column: string,
        role: ColumnRole,
    ) {

        setRoles((previous) => ({
            ...previous,
            [column]: role,
        }));
    }


    function buildConfig(): PreprocessingRequest {

        const ignoredColumns = dataset.columns.filter(
            (column) => (
                column !== targetColumn &&
                roles[column] === "ignore"
            ),
        );

        const numericColumns = dataset.columns.filter(
            (column) => (
                column !== targetColumn &&
                roles[column] === "numeric"
            ),
        );

        const categoricalColumns = dataset.columns.filter(
            (column) => (
                column !== targetColumn &&
                roles[column] === "categorical"
            ),
        );

        return {
            target_column: targetColumn,
            task_type: taskType,

            test_size: Number(testSize),
            random_state: Number(randomState),

            ignored_columns: ignoredColumns,
            numeric_columns: numericColumns,
            categorical_columns: categoricalColumns,

            numeric_imputation: numericImputation,
            numeric_fill_value: 0,

            categorical_imputation: categoricalImputation,
            categorical_fill_value: categoricalFill,

            scaling,
            drop_duplicates: dropDuplicates,

            max_categories: Number(maxCategories),
        };
    }


    async function handleRun() {

        if (!targetColumn) {
            setError("Select a target column.");
            return;
        }

        if (
            !Number.isInteger(Number(randomState)) ||
            Number(randomState) < 0
        ) {
            setError("Random state must be a non-negative integer.");
            return;
        }

        setRunning(true);
        setError(null);
        setResult(null);

        try {

            const response = await runPreprocessing(
                dataset.id,
                buildConfig(),
            );

            setResult(response);

            await onCompleted();

        } catch (err) {

            setError(getErrorMessage(err));

        } finally {

            setRunning(false);

        }
    }


    const inputClass =
        "mt-2 w-full rounded-lg border border-white/10 bg-[#080b12] px-3 py-2.5 text-sm text-slate-200 outline-none focus:border-indigo-400";

    const labelClass =
        "text-sm font-medium text-slate-300";


    return (

        <section className="overflow-hidden rounded-xl border border-indigo-400/20 bg-white/[0.03]">

            {/* HEADER */}

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-6">

                <div>

                    <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                        ML Data Preparation
                    </p>

                    <h3 className="mt-2 text-xl font-semibold">
                        Preprocess Dataset
                    </h3>

                    <p className="mt-1 text-sm text-slate-500">
                        {dataset.filename} · {dataset.row_count.toLocaleString()} rows
                    </p>

                </div>


                <button
                    onClick={onClose}
                    disabled={running}
                    className="rounded-lg border border-white/10 px-4 py-2 text-sm text-slate-400 transition hover:bg-white/5 disabled:opacity-40"
                >
                    Close
                </button>

            </div>


            <div className="space-y-7 p-6">

                {/* TARGET AND TASK */}

                <div>

                    <h4 className="font-semibold">
                        1. Target Configuration
                    </h4>

                    <p className="mt-1 text-xs text-slate-500">
                        Choose the variable the model will predict.
                    </p>


                    <div className="mt-4 grid gap-5 sm:grid-cols-2">

                        <div>

                            <label className={labelClass}>
                                Target column
                            </label>

                            <select
                                value={targetColumn}
                                onChange={(event) => setTargetColumn(event.target.value)}
                                className={inputClass}
                            >

                                {dataset.columns.map((column) => (
                                    <option key={column} value={column}>
                                        {column}
                                    </option>
                                ))}

                            </select>

                        </div>


                        <div>

                            <label className={labelClass}>
                                Problem type
                            </label>

                            <select
                                value={taskType}
                                onChange={(event) =>
                                    setTaskType(event.target.value as PreprocessingTask)
                                }
                                className={inputClass}
                            >
                                <option value="classification">
                                    Classification
                                </option>

                                <option value="regression">
                                    Regression
                                </option>

                            </select>

                        </div>

                    </div>

                </div>


                {/* COLUMN ROLES */}

                <div>

                    <h4 className="font-semibold">
                        2. Feature Selection and Column Roles
                    </h4>

                    <p className="mt-1 text-xs leading-5 text-slate-500">
                        Auto uses the detected data type. Override it when
                        a numeric-looking column represents a category,
                        such as Pclass.
                    </p>


                    <div className="mt-4 overflow-hidden rounded-lg border border-white/10">

                        <div className="grid grid-cols-[minmax(0,1fr)_160px] gap-3 bg-white/[0.03] px-4 py-3 text-xs uppercase tracking-wider text-slate-500">

                            <span>Column</span>
                            <span>Feature role</span>

                        </div>


                        <div className="divide-y divide-white/5">

                            {dataset.columns
                                .filter((column) => column !== targetColumn)
                                .map((column) => (

                                    <div
                                        key={column}
                                        className="grid grid-cols-[minmax(0,1fr)_160px] items-center gap-3 px-4 py-3"
                                    >

                                        <span className="truncate text-sm text-slate-300">
                                            {column}
                                        </span>


                                        <select
                                            value={roles[column] ?? "auto"}
                                            onChange={(event) =>
                                                updateRole(
                                                    column,
                                                    event.target.value as ColumnRole,
                                                )
                                            }
                                            className="rounded-md border border-white/10 bg-[#080b12] px-2 py-2 text-xs text-slate-300 outline-none focus:border-indigo-400"
                                        >

                                            <option value="auto">
                                                Auto detect
                                            </option>

                                            <option value="numeric">
                                                Numeric
                                            </option>

                                            <option value="categorical">
                                                Categorical
                                            </option>

                                            <option value="ignore">
                                                Ignore
                                            </option>

                                        </select>

                                    </div>

                                ))}

                        </div>

                    </div>

                </div>


                {/* SPLIT CONFIGURATION */}

                <div>

                    <h4 className="font-semibold">
                        3. Train/Test Split
                    </h4>

                    <div className="mt-4 grid gap-5 sm:grid-cols-2">

                        <div>

                            <label className={labelClass}>
                                Test set size
                            </label>

                            <select
                                value={testSize}
                                onChange={(event) => setTestSize(event.target.value)}
                                className={inputClass}
                            >
                                <option value="0.1">10% Test · 90% Train</option>
                                <option value="0.2">20% Test · 80% Train</option>
                                <option value="0.25">25% Test · 75% Train</option>
                                <option value="0.3">30% Test · 70% Train</option>
                                <option value="0.4">40% Test · 60% Train</option>
                            </select>

                        </div>


                        <div>

                            <label className={labelClass}>
                                Random state
                            </label>

                            <input
                                type="number"
                                min="0"
                                value={randomState}
                                onChange={(event) => setRandomState(event.target.value)}
                                className={inputClass}
                            />

                        </div>

                    </div>

                    <p className="mt-3 text-xs leading-5 text-slate-500">
                        Classification runs use stratified splitting to
                        preserve class proportions. Regression runs use
                        a shuffled random split.
                    </p>

                </div>


                {/* MISSING VALUES */}

                <div>

                    <h4 className="font-semibold">
                        4. Missing Value Handling
                    </h4>

                    <div className="mt-4 grid gap-5 sm:grid-cols-2">

                        <div>

                            <label className={labelClass}>
                                Numeric imputation
                            </label>

                            <select
                                value={numericImputation}
                                onChange={(event) =>
                                    setNumericImputation(
                                        event.target.value as typeof numericImputation,
                                    )
                                }
                                className={inputClass}
                            >

                                <option value="median">Median</option>
                                <option value="mean">Mean</option>
                                <option value="constant">Constant (0)</option>

                            </select>

                        </div>


                        <div>

                            <label className={labelClass}>
                                Categorical imputation
                            </label>

                            <select
                                value={categoricalImputation}
                                onChange={(event) =>
                                    setCategoricalImputation(
                                        event.target.value as typeof categoricalImputation,
                                    )
                                }
                                className={inputClass}
                            >

                                <option value="most_frequent">
                                    Most frequent
                                </option>

                                <option value="constant">
                                    Constant value
                                </option>

                            </select>

                        </div>


                        {categoricalImputation === "constant" && (

                            <div>

                                <label className={labelClass}>
                                    Categorical fill value
                                </label>

                                <input
                                    type="text"
                                    value={categoricalFill}
                                    onChange={(event) =>
                                        setCategoricalFill(event.target.value)
                                    }
                                    className={inputClass}
                                />

                            </div>

                        )}

                    </div>

                </div>


                {/* TRANSFORMATIONS */}

                <div>

                    <h4 className="font-semibold">
                        5. Feature Transformations
                    </h4>

                    <div className="mt-4 grid gap-5 sm:grid-cols-2">

                        <div>

                            <label className={labelClass}>
                                Numeric scaling
                            </label>

                            <select
                                value={scaling}
                                onChange={(event) =>
                                    setScaling(
                                        event.target.value as typeof scaling,
                                    )
                                }
                                className={inputClass}
                            >

                                <option value="none">No scaling</option>
                                <option value="standard">StandardScaler</option>
                                <option value="minmax">MinMaxScaler</option>
                                <option value="robust">RobustScaler</option>

                            </select>

                        </div>


                        <div>

                            <label className={labelClass}>
                                Maximum categories per feature
                            </label>

                            <input
                                type="number"
                                min="2"
                                max="500"
                                value={maxCategories}
                                onChange={(event) =>
                                    setMaxCategories(event.target.value)
                                }
                                className={inputClass}
                            />

                        </div>

                    </div>


                    <label className="mt-5 flex items-center gap-3 text-sm text-slate-300">

                        <input
                            type="checkbox"
                            checked={dropDuplicates}
                            onChange={(event) =>
                                setDropDuplicates(event.target.checked)
                            }
                            className="h-4 w-4 accent-indigo-500"
                        />

                        Remove duplicate rows before splitting

                    </label>

                </div>


                {/* ERROR */}

                {error && (

                    <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-4 text-sm text-red-400">
                        {error}
                    </div>

                )}


                {/* RUN */}

                <div className="border-t border-white/10 pt-6">

                    <p className="mb-4 text-xs leading-5 text-slate-500">
                        The original dataset will remain unchanged.
                        A new training dataset, test dataset and
                        reproducibility record will be created.
                    </p>

                    <button
                        onClick={handleRun}
                        disabled={running || !targetColumn || dataset.columns.length < 2}
                        className="w-full rounded-lg bg-indigo-500 px-5 py-3 font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >

                        {running
                            ? "Preparing dataset..."
                            : "Run Preprocessing"}

                    </button>

                </div>


                {/* RESULT */}

                {result && (

                    <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-5">

                        <p className="font-semibold text-emerald-400">
                            Preprocessing completed successfully.
                        </p>


                        <div className="mt-5 grid gap-4 sm:grid-cols-3">

                            <div>
                                <p className="text-xs text-slate-500">
                                    Rows retained
                                </p>
                                <p className="mt-1 text-xl font-bold text-slate-200">
                                    {result.rows_after.toLocaleString()}
                                </p>
                            </div>

                            <div>
                                <p className="text-xs text-slate-500">
                                    Training rows
                                </p>
                                <p className="mt-1 text-xl font-bold text-slate-200">
                                    {result.train_rows.toLocaleString()}
                                </p>
                            </div>

                            <div>
                                <p className="text-xs text-slate-500">
                                    Test rows
                                </p>
                                <p className="mt-1 text-xl font-bold text-slate-200">
                                    {result.test_rows.toLocaleString()}
                                </p>
                            </div>

                        </div>


                        <div className="mt-5 space-y-2 text-xs text-slate-400">

                            <p>
                                Duplicates removed: {result.duplicate_rows_removed}
                            </p>

                            <p>
                                Missing target rows removed: {result.missing_target_rows_removed}
                            </p>

                            <p>
                                Empty columns removed: {result.dropped_empty_columns.join(", ") || "None"}
                            </p>

                            <p>
                                Transformed features: {result.feature_columns.length}
                            </p>

                        </div>


                        <div className="mt-5 border-t border-emerald-500/10 pt-4 text-xs text-slate-400">

                            <p>
                                Training dataset ID:
                            </p>

                            <p className="mt-1 break-all font-mono text-slate-300">
                                {result.train_dataset_id}
                            </p>

                            <p className="mt-3">
                                Test dataset ID:
                            </p>

                            <p className="mt-1 break-all font-mono text-slate-300">
                                {result.test_dataset_id}
                            </p>

                            <p className="mt-4 break-all">
                                Preprocessing run ID: {result.id}
                            </p>

                        </div>

                    </div>

                )}

            </div>

        </section>

    );
}
