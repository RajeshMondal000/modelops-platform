import { useRef, useState, useEffect } from "react";

import PreprocessingPanel from "./components/PreprocessingPanel";

import ApplyPipelinePanel from "./components/ApplyPipelinePanel";
import ModelRegistryWorkspace from "./components/ModelRegistryWorkspace";
import TrainingWorkspace from "./components/TrainingWorkspace";
import MonitoringWorkspace from "./components/MonitoringWorkspace";
import DeploymentsWorkspace from "./components/DeploymentsWorkspace";
import {
  pairWithLocalRuntime,
  restoreRuntimeSession,
  disconnectRuntime,
  getRuntimeInfo,
  hasSavedRuntimeSession,
  type RuntimeConnectionStatus,
  type RuntimeInfo,
} from "./services/runtime/client";

import {
  listDatasets,
  uploadDataset,
  previewDataset,
  deleteDataset,
  getDatasetProfile,
  type Dataset,
  type DatasetPreview,
  type DatasetProfile,
} from "./services/datasets";

import OverviewWorkspace from "./components/OverviewWorkspace";
import DatasetLineageWorkspace from "./components/DatasetLineageWorkspace";

import WorkspaceNavigation, {
  MobileWorkspaceNavigation,
} from "./components/WorkspaceNavigation";
import {
  WORKSPACE_META,
  type WorkspaceView,
} from "./components/workspaceNavgroupMeta";

function formatBytes(bytes: number): string {

  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}


function formatDate(value: string): string {

  return new Date(value).toLocaleString();
}


function getErrorMessage(error: unknown): string {

  return error instanceof Error
    ? error.message
    : "An unexpected error occurred.";
}


function App() {

  // -----------------------------------
  // RUNTIME AUTHENTICATION
  // -----------------------------------

  const [pairingCode, setPairingCode] = useState("");

  const [status, setStatus] =
    useState<RuntimeConnectionStatus>("disconnected");

  const [runtime, setRuntime] =
    useState<RuntimeInfo | null>(null);

  const [hasSavedSession, setHasSavedSession] =
    useState(hasSavedRuntimeSession);

  const [activeView, setActiveView] =
    useState<WorkspaceView>("overview");

  // -----------------------------------
  // DATASETS
  // -----------------------------------

  const [datasets, setDatasets] = useState<Dataset[]>([]);

  const [datasetTotal, setDatasetTotal] = useState(0);

  const [selectedFile, setSelectedFile] =
    useState<File | null>(null);

  const [uploading, setUploading] = useState(false);

  const [loadingDatasets, setLoadingDatasets] =
    useState(false);

  const [selectedPreview, setSelectedPreview] =
    useState<DatasetPreview | null>(null);

  const [previewLoading, setPreviewLoading] = useState(false);

  const [selectedProfile, setSelectedProfile] =
    useState<DatasetProfile | null>(null);

  const [preprocessingDataset, setPreprocessingDataset] =
    useState<Dataset | null>(null);

  const [applyingDataset, setApplyingDataset] =
    useState<Dataset | null>(null);

  const [profileLoading, setProfileLoading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // -----------------------------------
  // FEEDBACK
  // -----------------------------------

  const [error, setError] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);


  // ===================================
  // DATASET OPERATIONS
  // ===================================

  async function refreshDatasets() {

    setLoadingDatasets(true);

    try {

      const result = await listDatasets();

      setDatasets(result.items);
      setDatasetTotal(result.total);

    } finally {

      setLoadingDatasets(false);

    }
  }


  async function establishConnection() {

    const info = await getRuntimeInfo();

    setRuntime(info);
    setStatus("connected");
    setHasSavedSession(true);

    const result = await listDatasets();

    setDatasets(result.items);
    setDatasetTotal(result.total);
  }


  // ===================================
  // AUTOMATIC RUNTIME RECONNECTION
  // ===================================

  useEffect(() => {

    if (!hasSavedSession) {
      return;
    }

    let active = true;
    let checking = false;
    let previouslyConnected = false;

    async function checkRuntime() {

      if (!active || checking) {
        return;
      }

      checking = true;

      try {

        // authenticatedRuntimeFetch automatically refreshes
        // credentials if the API has restarted or the access
        // token has expired.
        const info = await getRuntimeInfo();

        if (!active) return;

        setRuntime(info);
        setStatus("connected");
        setHasSavedSession(true);
        setError(null);

        // Load datasets only when a connection is first
        // established or restored, not on every heartbeat.
        if (!previouslyConnected) {

          previouslyConnected = true;

          const result = await listDatasets();

          if (!active) return;

          setDatasets(result.items);
          setDatasetTotal(result.total);
        }

      } catch (err) {

        if (!active) return;

        previouslyConnected = false;

        setRuntime(null);
        setStatus("error");

        setHasSavedSession(
          hasSavedRuntimeSession(),
        );

        setError(
          hasSavedRuntimeSession()
            ? "The local runtime is temporarily unavailable. ModelOps will retry the connection automatically."
            : getErrorMessage(err),
        );

      } finally {

        checking = false;

      }
    }

    // Try immediately on application startup.
    void checkRuntime();

    // Retry periodically while the browser remains open.
    const timer = window.setInterval(
      () => {
        void checkRuntime();
      },
      10000,
    );

    // Retry immediately when network connectivity returns.
    window.addEventListener(
      "online",
      checkRuntime,
    );

    return () => {

      active = false;

      window.clearInterval(timer);

      window.removeEventListener(
        "online",
        checkRuntime,
      );

    };

  }, [hasSavedSession]);


  // ===================================
  // PAIR RUNTIME
  // ===================================

  async function handlePair() {

    setStatus("connecting");
    setError(null);
    setNotice(null);

    try {

      await pairWithLocalRuntime(pairingCode);

      setPairingCode("");

      await establishConnection();

    } catch (err) {

      setStatus("error");
      setHasSavedSession(hasSavedRuntimeSession());
      setError(getErrorMessage(err));

    }
  }


  // ===================================
  // RESTORE SESSION
  // ===================================

  async function handleRestore() {

    setStatus("connecting");
    setError(null);
    setNotice(null);

    try {

      await restoreRuntimeSession();

      await establishConnection();

    } catch (err) {

      setStatus("error");
      setHasSavedSession(hasSavedRuntimeSession());
      setError(getErrorMessage(err));

    }
  }


  // ===================================
  // DISCONNECT
  // ===================================

  async function handleDisconnect() {

    try {

      await disconnectRuntime();

    } catch (err) {

      setError(getErrorMessage(err));

    } finally {

      setStatus("disconnected");
      setRuntime(null);
      setDatasets([]);
      setDatasetTotal(0);
      setSelectedPreview(null);
      setHasSavedSession(hasSavedRuntimeSession());
      setSelectedProfile(null);
      setPreprocessingDataset(null);
      setApplyingDataset(null);
      setActiveView("overview");

    }
  }


  // ===================================
  // UPLOAD DATASET
  // ===================================

  async function handleUpload() {

    if (!selectedFile) {
      setError("Select a CSV file first.");
      return;
    }

    setUploading(true);
    setError(null);
    setNotice(null);

    try {

      const uploaded = await uploadDataset(selectedFile);

      setNotice(
        `${uploaded.filename} uploaded successfully.`
      );

      setSelectedFile(null);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      await refreshDatasets();

    } catch (err) {

      setError(getErrorMessage(err));

    } finally {

      setUploading(false);

    }
  }


  // ===================================
  // PREVIEW DATASET
  // ===================================

  async function handlePreview(datasetId: string) {

    setPreviewLoading(true);
    setError(null);
    setSelectedPreview(null);
    setSelectedProfile(null);

    try {

      const result = await previewDataset(datasetId, 20);

      setSelectedPreview(result);

    } catch (err) {

      setError(getErrorMessage(err));

    } finally {

      setPreviewLoading(false);

    }
  }


  async function handleProfile(datasetId: string) {

    setProfileLoading(true);
    setError(null);
    setNotice(null);

    setSelectedPreview(null);
    setSelectedProfile(null);

    try {

      const result = await getDatasetProfile(datasetId);

      setSelectedProfile(result);

    } catch (err) {

      setError(getErrorMessage(err));

    } finally {

      setProfileLoading(false);

    }
  }


  // ===================================
  // DELETE DATASET
  // ===================================

  async function handleDelete(dataset: Dataset) {

    const confirmed = window.confirm(
      [
        `Delete "${dataset.filename}" permanently?`,
        "",
        "Deletion is allowed only when no preprocessing or training workflow depends on this dataset.",
        "",
        "Prepared train/test datasets should be removed through their parent preprocessing run.",
      ].join("\n"),
    );

    if (!confirmed) return;

    setError(null);
    setNotice(null);

    try {

      await deleteDataset(dataset.id);

      setNotice(
        `${dataset.filename} was deleted.`
      );

      if (selectedPreview?.dataset_id === dataset.id) {
        setSelectedPreview(null);
      }

      if (selectedProfile?.dataset_id === dataset.id) {
        setSelectedProfile(null);
      }

      if (applyingDataset?.id === dataset.id) {
        setApplyingDataset(null);
      }

      if (preprocessingDataset?.id === dataset.id) {
        setPreprocessingDataset(null);
      }

      await refreshDatasets();

    } catch (err) {

      setError(getErrorMessage(err));

    }
  }


  // ===================================
  // UI
  // ===================================

  const statusStyles: Record<RuntimeConnectionStatus, string> = {
    disconnected: "text-slate-400",
    connecting: "text-yellow-400",
    connected: "text-emerald-400",
    error: "text-red-400",
  };

  const statusLabels: Record<RuntimeConnectionStatus, string> = {
    disconnected: "Not connected",
    connecting: "Connecting...",
    connected: "Connected",
    error: "Connection failed",
  };


  return (
    <main className="min-h-screen bg-[#080b12] text-slate-100">
      {status === "connected" && runtime && (
        <WorkspaceNavigation
          activeView={activeView}
          onNavigate={setActiveView}
          runtimeLabel={`${runtime.service} · v${runtime.version}`}
        />
      )}

      <div
        className={
          status === "connected" && runtime
            ? "w-full px-5 py-8 sm:px-8 lg:ml-64 lg:w-[calc(100%-16rem)]"
            : "mx-auto max-w-7xl px-5 py-8 sm:px-8"
        }
      >

        {/* HEADER */}

        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-6">
          <div className="min-w-0">
            {status === "connected" && runtime ? (
              <>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-400">
                  MODELOPS / WORKSPACE
                </p>

                <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
                  {WORKSPACE_META[activeView].title}
                </h1>

                <p className="mt-1 text-sm text-slate-500">
                  {WORKSPACE_META[activeView].description}
                </p>
              </>
            ) : (
              <>
                <h1 className="text-2xl font-bold tracking-tight">
                  Model<span className="text-indigo-400">Ops</span>
                </h1>

                <p className="mt-1 text-sm text-slate-500">
                  Machine Learning Lifecycle Platform
                </p>
              </>
            )}
          </div>

          <div className="flex items-center gap-4">
            <span className={`text-sm font-medium ${statusStyles[status]}`}>
              ● {statusLabels[status]}
            </span>

            {status === "connected" && (
              <button
                onClick={handleDisconnect}
                className="rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-300 transition hover:bg-white/5"
              >
                Disconnect
              </button>
            )}
          </div>
        </header>

        {status === "connected" && runtime && (
          <MobileWorkspaceNavigation
            activeView={activeView}
            onNavigate={setActiveView}
          />
        )}


        {/* INTRODUCTION */}

        {!(status === "connected" && runtime) && (
          <section className="py-12">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-400">
              LOCAL-FIRST ML PLATFORM
            </p>

            <h2 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Your machine learning lifecycle,
              <span className="text-indigo-300">
                {" "}connected.
              </span>
            </h2>

            <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-400 sm:text-base">
              Connect your local ModelOps runtime to manage datasets,
              preprocessing, model training, registration, deployment
              and monitoring through a unified workspace.
            </p>
          </section>
        )}


        {/* NOTIFICATIONS */}

        {error && (

          <div className="mb-6 rounded-xl border border-red-500/20 bg-red-500/5 p-4">

            <p className="text-sm font-semibold text-red-400">
              Something went wrong
            </p>

            <p className="mt-1 text-sm text-slate-400">
              {error}
            </p>

          </div>

        )}


        {notice && (

          <div className="mb-6 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">

            <p className="text-sm text-emerald-400">
              {notice}
            </p>

          </div>

        )}


        {/* RUNTIME CONNECTION */}

        {status !== "connected" && (

          <section className="max-w-xl rounded-xl border border-white/10 bg-white/[0.03] p-6">

            <h3 className="text-lg font-semibold">
              Connect Local Runtime
            </h3>

            <p className="mt-2 text-sm leading-6 text-slate-400">
              Start your ModelOps Docker runtime and
              retrieve the pairing code from its logs.
            </p>

            <div className="mt-6">

              <label
                htmlFor="pairing-code"
                className="text-sm font-medium text-slate-300"
              >
                Runtime pairing code
              </label>

              <input
                id="pairing-code"
                type="text"
                value={pairingCode}
                onChange={(event) =>
                  setPairingCode(
                    event.target.value.toUpperCase()
                  )
                }
                placeholder="XXXXX-XXXXX"
                maxLength={11}
                autoComplete="off"
                spellCheck={false}
                className="mt-3 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 font-mono tracking-widest text-white outline-none focus:border-indigo-400"
              />

            </div>


            <button
              onClick={handlePair}
              disabled={
                status === "connecting" ||
                pairingCode.replace(/-/g, "").length !== 10
              }
              className="mt-5 w-full rounded-lg bg-indigo-500 px-5 py-3 font-semibold transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {status === "connecting"
                ? "Connecting..."
                : "Pair Local Runtime"}
            </button>


            {hasSavedSession && (

              <button
                onClick={handleRestore}
                disabled={status === "connecting"}
                className="mt-3 w-full rounded-lg border border-white/10 px-5 py-3 text-sm font-medium text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
              >
                Reconnect Remembered Device
              </button>

            )}

            <p className="mt-5 text-xs leading-6 text-slate-500">
              Pair your browser with the local runtime once.
              After pairing, ModelOps will remember this device
              and reconnect automatically after browser reloads
              or local runtime restarts.
            </p>

          </section>

        )}


        {/* CONNECTED WORKSPACE */}

        {status === "connected" && runtime && (

          <section className="space-y-8">

            {/* RUNTIME SUMMARY */}

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-5">

              <div>

                <p className="text-sm font-semibold text-emerald-400">
                  Runtime authenticated
                </p>

                <p className="mt-1 text-xs text-slate-400">
                  {runtime.service} · v{runtime.version} · {runtime.environment}
                </p>

              </div>

              <p className="font-mono text-xs text-slate-500">
                {runtime.runtime_id}
              </p>

            </div>


            {/* OVERVIEW DASHBOARD */}

            {activeView === "overview" && (
              <OverviewWorkspace
                datasets={datasets}
                datasetTotal={datasetTotal}
                active={activeView === "overview"}
                onNavigate={setActiveView}
              />
            )}


            {/* DATASET LINEAGE */}

            {activeView === "lineage" && (
              <DatasetLineageWorkspace
                datasets={datasets}
                active={activeView === "lineage"}
                onNavigate={setActiveView}
              />
            )}


            {/* DATASET WORKSPACE */}

            {activeView === "datasets" && (
              <>

                {/* SUMMARY CARDS */}

                <div className="grid gap-4 sm:grid-cols-3">

                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">

                    <p className="text-sm text-slate-500">
                      Total datasets
                    </p>

                    <p className="mt-2 text-3xl font-bold">
                      {datasetTotal}
                    </p>

                  </div>


                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">

                    <p className="text-sm text-slate-500">
                      Stored files
                    </p>

                    <p className="mt-2 text-3xl font-bold">
                      {datasets.length}
                    </p>

                  </div>


                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">

                    <p className="text-sm text-slate-500">
                      Supported format
                    </p>

                    <p className="mt-2 text-3xl font-bold">
                      CSV
                    </p>

                  </div>

                </div>


                {/* UPLOAD SECTION */}

                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6">

                  <div>

                    <h3 className="text-lg font-semibold">
                      Upload Dataset
                    </h3>

                    <p className="mt-1 text-sm text-slate-500">
                      Upload a UTF-8 comma-separated CSV file.
                      Maximum size: 100 MB by default.
                    </p>

                  </div>


                  <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,text/csv"
                      onChange={(event) =>
                        setSelectedFile(
                          event.target.files?.[0] ?? null
                        )
                      }
                      className="block w-full text-sm text-slate-400 file:mr-4 file:rounded-lg file:border-0 file:bg-indigo-500/15 file:px-4 file:py-3 file:font-medium file:text-indigo-300 hover:file:bg-indigo-500/25"
                    />


                    <button
                      onClick={handleUpload}
                      disabled={!selectedFile || uploading}
                      className="shrink-0 rounded-lg bg-indigo-500 px-6 py-3 text-sm font-semibold transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {uploading ? "Uploading..." : "Upload CSV"}
                    </button>

                  </div>


                  {selectedFile && (

                    <p className="mt-3 text-xs text-slate-500">
                      Selected: {selectedFile.name} · {formatBytes(selectedFile.size)}
                    </p>

                  )}

                </div>


                {/* DATASET TABLE */}

                <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">

                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-6">

                    <div>

                      <h3 className="text-lg font-semibold">
                        Your Datasets
                      </h3>

                      <p className="mt-1 text-sm text-slate-500">
                        Uploaded datasets in this local workspace.
                      </p>

                    </div>


                    <button
                      onClick={refreshDatasets}
                      disabled={loadingDatasets}
                      className="rounded-lg border border-white/10 px-4 py-2 text-sm text-slate-300 transition hover:bg-white/5 disabled:opacity-40"
                    >
                      {loadingDatasets ? "Refreshing..." : "Refresh"}
                    </button>

                  </div>


                  {loadingDatasets && datasets.length === 0 ? (

                    <div className="p-10 text-center text-sm text-slate-500">
                      Loading datasets...
                    </div>

                  ) : datasets.length === 0 ? (

                    <div className="p-12 text-center">

                      <p className="text-base font-medium text-slate-300">
                        No datasets yet
                      </p>

                      <p className="mt-2 text-sm text-slate-500">
                        Upload your first CSV dataset to get started.
                      </p>

                    </div>

                  ) : (

                    <div className="overflow-x-auto">

                      <table className="w-full min-w-[850px] text-left text-sm">

                        <thead className="bg-white/[0.03] text-xs uppercase tracking-wider text-slate-500">

                          <tr>
                            <th className="px-6 py-4">Dataset</th>
                            <th className="px-6 py-4">Rows</th>
                            <th className="px-6 py-4">Columns</th>
                            <th className="px-6 py-4">Size</th>
                            <th className="px-6 py-4">Uploaded</th>
                            <th className="px-6 py-4">Actions</th>
                          </tr>

                        </thead>


                        <tbody className="divide-y divide-white/5">

                          {datasets.map((dataset) => (

                            <tr
                              key={dataset.id}
                              className="transition hover:bg-white/[0.025]"
                            >

                              <td className="px-6 py-4">

                                <p className="font-medium text-slate-200">
                                  {dataset.filename}
                                </p>

                                <p className="mt-1 text-xs text-slate-600">
                                  {dataset.id}
                                </p>

                              </td>


                              <td className="px-6 py-4 tabular-nums text-slate-300">
                                {dataset.row_count.toLocaleString()}
                              </td>


                              <td className="px-6 py-4 tabular-nums text-slate-300">
                                {dataset.columns.length}
                              </td>


                              <td className="px-6 py-4 text-slate-300">
                                {formatBytes(dataset.size_bytes)}
                              </td>


                              <td className="px-6 py-4 text-xs text-slate-400">
                                {formatDate(dataset.created_at)}
                              </td>


                              <td className="px-6 py-4">

                                <div className="flex items-center gap-2">

                                  <button
                                    onClick={() => handlePreview(dataset.id)}
                                    className="rounded-md border border-indigo-400/20 px-3 py-2 text-xs font-medium text-indigo-300 transition hover:bg-indigo-500/10"
                                  >
                                    Preview
                                  </button>

                                  <button
                                    onClick={() => handleProfile(dataset.id)}
                                    disabled={profileLoading}
                                    className="rounded-md border border-emerald-400/20 px-3 py-2 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/10 disabled:opacity-40"
                                  >
                                    Profile
                                  </button>

                                  <button
                                    onClick={() => {
                                      setSelectedPreview(null);
                                      setSelectedProfile(null);
                                      setPreprocessingDataset(dataset);
                                    }}
                                    className="rounded-md border border-purple-400/20 px-3 py-2 text-xs font-medium text-purple-300 transition hover:bg-purple-500/10"
                                  >
                                    Prepare
                                  </button>

                                  <button
                                    onClick={() => {
                                      setSelectedPreview(null);
                                      setSelectedProfile(null);
                                      setPreprocessingDataset(null);
                                      setApplyingDataset(dataset);
                                    }}
                                    className="rounded-md border border-purple-400/20 px-3 py-2 text-xs font-medium text-purple-300 transition hover:bg-purple-500/10"
                                  >
                                    Apply
                                  </button>

                                  <button
                                    onClick={() => handleDelete(dataset)}
                                    className="rounded-md border border-red-400/20 px-3 py-2 text-xs font-medium text-red-300 transition hover:bg-red-500/10"
                                  >
                                    Delete
                                  </button>

                                </div>

                              </td>

                            </tr>

                          ))}

                        </tbody>

                      </table>

                    </div>

                  )}

                </div>


                {/* CSV PREVIEW */}

                {(previewLoading || selectedPreview) && (

                  <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">

                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-6">

                      <div>

                        <h3 className="text-lg font-semibold">
                          Dataset Preview
                        </h3>

                        {selectedPreview && (

                          <p className="mt-1 text-sm text-slate-500">
                            {selectedPreview.filename}
                          </p>

                        )}

                      </div>


                      <button
                        onClick={() => setSelectedPreview(null)}
                        className="rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-400 transition hover:bg-white/5"
                      >
                        Close
                      </button>

                    </div>


                    {previewLoading ? (

                      <div className="p-10 text-center text-sm text-slate-500">
                        Loading preview...
                      </div>

                    ) : selectedPreview && (

                      <>

                        <div className="flex flex-wrap gap-5 border-b border-white/10 px-6 py-4 text-sm">

                          <p>
                            <span className="text-slate-500">Total rows:</span>{" "}
                            {selectedPreview.total_rows.toLocaleString()}
                          </p>

                          <p>
                            <span className="text-slate-500">Preview rows:</span>{" "}
                            {selectedPreview.returned_rows}
                          </p>

                          <p>
                            <span className="text-slate-500">Columns:</span>{" "}
                            {selectedPreview.columns.length}
                          </p>

                        </div>


                        <div className="overflow-x-auto">

                          <table className="w-full min-w-max text-left text-sm">

                            <thead className="bg-white/[0.03] text-xs uppercase tracking-wider text-slate-500">

                              <tr>

                                <th className="px-5 py-3">#</th>

                                {selectedPreview.columns.map((column, index) => (

                                  <th
                                    key={`${column}-${index}`}
                                    className="whitespace-nowrap px-5 py-3"
                                  >
                                    {column}
                                  </th>

                                ))}

                              </tr>

                            </thead>


                            <tbody className="divide-y divide-white/5">

                              {selectedPreview.rows.map((row, rowIndex) => (

                                <tr
                                  key={rowIndex}
                                  className="hover:bg-white/[0.025]"
                                >

                                  <td className="px-5 py-3 text-xs text-slate-600">
                                    {rowIndex + 1}
                                  </td>

                                  {row.map((cell, columnIndex) => (

                                    <td
                                      key={columnIndex}
                                      className="max-w-xs truncate px-5 py-3 text-slate-300"
                                      title={cell}
                                    >
                                      {cell}
                                    </td>

                                  ))}

                                </tr>

                              ))}

                            </tbody>

                          </table>

                        </div>


                        {selectedPreview.has_more && (

                          <p className="border-t border-white/10 px-6 py-4 text-xs text-slate-500">
                            Showing the first {selectedPreview.returned_rows} rows.
                            The complete dataset remains stored locally.
                          </p>

                        )}

                      </>

                    )}

                  </div>

                )}


                {/* DATASET PROFILE */}

                {(profileLoading || selectedProfile) && (

                  <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">

                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-6">

                      <div>

                        <h3 className="text-lg font-semibold">
                          Dataset Profile
                        </h3>

                        {selectedProfile && (
                          <p className="mt-1 text-sm text-slate-500">
                            {selectedProfile.filename}
                          </p>
                        )}

                      </div>

                      <button
                        onClick={() => setSelectedProfile(null)}
                        className="rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-400 transition hover:bg-white/5"
                      >
                        Close
                      </button>

                    </div>


                    {profileLoading ? (

                      <div className="p-10 text-center text-sm text-slate-500">
                        Analyzing dataset columns and statistics...
                      </div>

                    ) : selectedProfile && (

                      <div className="space-y-6 p-6">

                        {/* OVERVIEW */}

                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">

                          <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">
                            <p className="text-xs text-slate-500">Rows</p>
                            <p className="mt-2 text-2xl font-bold">
                              {selectedProfile.row_count.toLocaleString()}
                            </p>
                          </div>

                          <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">
                            <p className="text-xs text-slate-500">Columns</p>
                            <p className="mt-2 text-2xl font-bold">
                              {selectedProfile.column_count}
                            </p>
                          </div>

                          <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">
                            <p className="text-xs text-slate-500">Missing cells</p>
                            <p className="mt-2 text-2xl font-bold">
                              {selectedProfile.missing_cells.toLocaleString()}
                            </p>
                          </div>

                          <div className="rounded-lg border border-white/10 bg-[#080b12] p-4">
                            <p className="text-xs text-slate-500">Missing percentage</p>
                            <p className="mt-2 text-2xl font-bold">
                              {selectedProfile.missing_percentage.toFixed(2)}%
                            </p>
                          </div>

                        </div>


                        {/* DATA QUALITY */}

                        <div className="rounded-lg border border-white/10 bg-[#080b12] p-5">

                          <h4 className="font-semibold">
                            Data Quality Summary
                          </h4>

                          <p className="mt-1 text-xs text-slate-500">
                            Automatically detected data-quality conditions.
                          </p>

                          <div className="mt-5 grid gap-5 sm:grid-cols-2">

                            <div>

                              <p className="text-sm font-medium text-slate-300">
                                Columns with missing values
                              </p>

                              <p className="mt-2 text-sm text-slate-400">
                                {selectedProfile.quality_summary.columns_with_missing_values.join(", ") || "None"}
                              </p>

                            </div>


                            <div>

                              <p className="text-sm font-medium text-slate-300">
                                High missingness (50% or more)
                              </p>

                              <p className="mt-2 text-sm text-slate-400">
                                {selectedProfile.quality_summary.high_missing_columns.join(", ") || "None"}
                              </p>

                            </div>


                            <div>

                              <p className="text-sm font-medium text-slate-300">
                                Empty columns
                              </p>

                              <p className="mt-2 text-sm text-slate-400">
                                {selectedProfile.quality_summary.empty_columns.join(", ") || "None"}
                              </p>

                            </div>


                            <div>

                              <p className="text-sm font-medium text-slate-300">
                                Constant columns
                              </p>

                              <p className="mt-2 text-sm text-slate-400">
                                {selectedProfile.quality_summary.constant_columns.join(", ") || "None"}
                              </p>

                            </div>

                          </div>

                        </div>


                        {/* COLUMN PROFILES */}

                        <div>

                          <div className="mb-4">

                            <h4 className="font-semibold">
                              Column Analysis
                            </h4>

                            <p className="mt-1 text-xs text-slate-500">
                              Inferred types, missing values, cardinality and statistics.
                            </p>

                          </div>


                          <div className="overflow-x-auto rounded-lg border border-white/10">

                            <table className="w-full min-w-[1000px] text-left text-sm">

                              <thead className="bg-white/[0.03] text-xs uppercase tracking-wider text-slate-500">

                                <tr>
                                  <th className="px-5 py-4">Column</th>
                                  <th className="px-5 py-4">Inferred type</th>
                                  <th className="px-5 py-4">Missing</th>
                                  <th className="px-5 py-4">Unique</th>
                                  <th className="px-5 py-4">Numeric statistics / Top values</th>
                                </tr>

                              </thead>


                              <tbody className="divide-y divide-white/5">

                                {selectedProfile.columns.map((column) => (

                                  <tr
                                    key={column.name}
                                    className="align-top hover:bg-white/[0.02]"
                                  >

                                    <td className="px-5 py-4 font-medium text-slate-200">
                                      {column.name}

                                      {column.is_constant && (
                                        <span className="ml-2 rounded bg-yellow-500/10 px-2 py-1 text-[10px] text-yellow-400">
                                          CONSTANT
                                        </span>
                                      )}

                                    </td>


                                    <td className="px-5 py-4">

                                      <span className="rounded-md border border-indigo-400/20 bg-indigo-500/10 px-2 py-1 text-xs text-indigo-300">
                                        {column.inferred_type}
                                      </span>

                                    </td>


                                    <td className="px-5 py-4">

                                      <p className="tabular-nums text-slate-300">
                                        {column.missing_count.toLocaleString()}
                                      </p>

                                      <p className="mt-1 text-xs text-slate-500">
                                        {column.missing_percentage.toFixed(1)}%
                                      </p>

                                      <div className="mt-2 h-1.5 w-24 overflow-hidden rounded-full bg-white/10">

                                        <div
                                          className="h-full rounded-full bg-amber-400"
                                          style={{
                                            width: `${Math.min(100, column.missing_percentage)}%`,
                                          }}
                                        />

                                      </div>

                                    </td>


                                    <td className="px-5 py-4 tabular-nums text-slate-300">

                                      {column.unique_count_is_exact
                                        ? column.unique_count.toLocaleString()
                                        : `≥ ${column.unique_count.toLocaleString()}`}

                                    </td>


                                    <td className="max-w-md px-5 py-4">

                                      {column.numeric_stats ? (

                                        <div className="space-y-1 text-xs leading-5 text-slate-400">

                                          <p>
                                            Min: {column.numeric_stats.minimum.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                            {" · "}
                                            Max: {column.numeric_stats.maximum.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                          </p>

                                          <p>
                                            Mean: {column.numeric_stats.mean.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                            {" · "}
                                            Median: {column.numeric_stats.median.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                          </p>

                                          <p>
                                            Std: {column.numeric_stats.standard_deviation.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                                          </p>

                                          {column.numeric_stats.median_is_approximate && (
                                            <p className="text-amber-400">
                                              Median estimated from a bounded sample.
                                            </p>
                                          )}

                                        </div>

                                      ) : column.top_values.length > 0 ? (

                                        <div className="space-y-1 text-xs text-slate-400">

                                          {column.top_values.map((item) => (
                                            <p key={item.value}>
                                              {item.value}: {item.count.toLocaleString()}
                                            </p>
                                          ))}

                                        </div>

                                      ) : (

                                        <span className="text-xs text-slate-600">
                                          No additional statistics
                                        </span>

                                      )}

                                    </td>

                                  </tr>

                                ))}

                              </tbody>

                            </table>

                          </div>

                        </div>


                        {/* PROFILE FOOTNOTE */}

                        <p className="text-xs leading-5 text-slate-600">
                          Numeric median may be estimated for large columns.
                          Unique counts show a lower bound when the tracking limit is reached.
                          Profiling does not modify the original dataset.
                        </p>

                      </div>

                    )}

                  </div>

                )}


                {/* PREPROCESSING PANEL */}

                {preprocessingDataset && (

                  <PreprocessingPanel
                    key={preprocessingDataset.id}
                    dataset={preprocessingDataset}
                    onClose={() => setPreprocessingDataset(null)}
                    onCompleted={refreshDatasets}
                  />

                )}


                {/* APPLY SAVED PIPELINE */}

                {applyingDataset && (

                  <ApplyPipelinePanel
                    key={applyingDataset.id}
                    dataset={applyingDataset}
                    onClose={() => setApplyingDataset(null)}
                    onCompleted={refreshDatasets}
                  />

                )}

              </>
            )}


            {/* MODEL TRAINING WORKSPACE */}

            {activeView === "training" && (
              <div>
                <TrainingWorkspace />
              </div>
            )}


            {/* MODEL REGISTRY AND INFERENCE */}

            {activeView === "registry" && (
              <div>
                <ModelRegistryWorkspace />
              </div>
            )}


            {/* MODEL DEPLOYMENT MANAGEMENT */}

            {activeView === "deployments" && (
              <div>
                <DeploymentsWorkspace />
              </div>
            )}


            {/* MODEL MONITORING */}

            {activeView === "monitoring" && (
              <div>
                <MonitoringWorkspace />
              </div>
            )}

          </section>

        )}


        {/* FOOTER */}

        <footer className="mt-20 border-t border-white/10 pt-6 text-xs text-slate-600">

          ModelOps · Open-source MLOps Platform · v0.1.0

        </footer>

      </div>

    </main>

  );

}


export default App;