import {
  useRef,
  useState,
  useEffect,
  useLayoutEffect,
} from "react";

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
  forgetRuntimeDevice,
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
import BrandLogo from "./components/BrandLogo";

import WorkspaceNavigation, {
  MobileWorkspaceNavigation,
  MobileRuntimeConnectionControl,
} from "./components/WorkspaceNavigation";

import WorkspaceSectionCard from "./components/WorkspaceSectionCard";
import WorkspaceHowToUse from "./components/WorkspaceHowToUse";
import PreviewWorkspace from "./components/PreviewWorkspace";
import {
  WORKSPACE_META,
  type WorkspaceView,
} from "./components/workspaceNavgroupMeta";
import DatasetProfileCharts from "./components/DatasetProfileCharts";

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

const MANUAL_DISCONNECT_KEY =
  "modelops.runtime.manually_disconnected";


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

  const [manuallyDisconnected, setManuallyDisconnected] =
    useState(() => {
      try {
        return (
          localStorage.getItem(MANUAL_DISCONNECT_KEY) === "true"
        );
      } catch {
        return false;
      }
    });

  const manuallyDisconnectedRef =
    useRef(manuallyDisconnected);


  function updateManualDisconnect(value: boolean) {

    manuallyDisconnectedRef.current = value;

    setManuallyDisconnected(value);

    try {

      if (value) {
        localStorage.setItem(MANUAL_DISCONNECT_KEY, "true");
      } else {
        localStorage.removeItem(MANUAL_DISCONNECT_KEY);
      }

    } catch {
      // Continue even if browser storage is unavailable.
    }
  }

  const [activeView, setActiveView] =
    useState<WorkspaceView>("overview");

  const [previewMode, setPreviewMode] = useState(false);

  // Reset the document scroll position whenever the user
  // switches between major workspaces.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [activeView]);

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

    if (
      previewMode ||
      !hasSavedSession ||
      manuallyDisconnected
    ) {
      return;
    }

    let active = true;
    let checking = false;
    let previouslyConnected = false;

    async function checkRuntime() {

      if (
        !active ||
        checking ||
        manuallyDisconnectedRef.current
      ) {
        return;
      }

      checking = true;

      try {

        // authenticatedRuntimeFetch automatically refreshes
        // credentials if the API has restarted or the access
        // token has expired.
        const info = await getRuntimeInfo();

        if (!active || manuallyDisconnectedRef.current) {
          return;
        }

        setRuntime(info);
        setStatus("connected");
        setHasSavedSession(true);
        setError(null);

        // Load datasets only when a connection is first
        // established or restored, not on every heartbeat.
        if (!previouslyConnected) {

          previouslyConnected = true;

          const result = await listDatasets();

          if (!active || manuallyDisconnectedRef.current) {
            return;
          }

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
            ? "ModelOps will retry the connection automatically."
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

  }, [
    hasSavedSession,
    manuallyDisconnected,
    previewMode,
  ]);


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
      updateManualDisconnect(false);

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
      updateManualDisconnect(false);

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

    // Stop automatic reconnection immediately.
    updateManualDisconnect(true);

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
      setSelectedProfile(null);

      setPreprocessingDataset(null);
      setApplyingDataset(null);

      // The remembered refresh token is still available.
      setHasSavedSession(hasSavedRuntimeSession());

      setActiveView("overview");
      setPreviewMode(false);

    }
  }

  async function handleForgetDevice() {

    const confirmed = window.confirm(
      [
        "Forget this browser permanently?",
        "",
        "The remembered device credentials will be revoked.",
        "You will need a fresh runtime pairing code to connect again.",
      ].join("\n"),
    );

    if (!confirmed) return;

    updateManualDisconnect(true);

    try {

      await forgetRuntimeDevice();

    } catch (err) {

      setError(getErrorMessage(err));

    } finally {

      setStatus("disconnected");
      setRuntime(null);

      setDatasets([]);
      setDatasetTotal(0);

      setSelectedPreview(null);
      setSelectedProfile(null);

      setPreprocessingDataset(null);
      setApplyingDataset(null);

      setHasSavedSession(hasSavedRuntimeSession());

      setActiveView("overview");
      setPreviewMode(false);

    }
  }

  function handleEnterPreview() {
    setError(null);
    setNotice(null);
    setActiveView("overview");
    setPreviewMode(true);
  }

  function handleExitPreview() {
    setPreviewMode(false);
    setActiveView("overview");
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

  const isRuntimeConnected =
    status === "connected" && runtime !== null;

  // Preview runs independently of runtime authentication.
  // The demo workspace contains only local sample data.
  if (previewMode) {
    return (
      <PreviewWorkspace
        onExit={handleExitPreview}
      />
    );
  }


  return (
    <main className="min-h-screen min-h-[100svh] bg-[#080b12] text-slate-100">

      {/* DESKTOP SIDEBAR */}
      {isRuntimeConnected && (
        <WorkspaceNavigation
          activeView={activeView}
          onNavigate={setActiveView}
          runtime={runtime}
          hasSavedSession={hasSavedSession}
          onForgetDevice={handleForgetDevice}
          onDisconnect={handleDisconnect}
        />
      )}

      {/* MAIN APPLICATION CONTAINER */}
      <div
        className={
          isRuntimeConnected
            ? "w-full px-5 py-3 sm:px-8 lg:pl-[352px]"
            : "flex min-h-[100svh] w-full flex-col px-6 py-2 sm:px-10 sm:py-3 lg:px-14"
        }
      >

        {/* HEADER */}
        <header
          className={[
            "flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07]",
            isRuntimeConnected
              ? "mb-3 pb-3"
              : "shrink-0 py-1 sm:py-1.5",
          ].join(" ")}
        >
          {/* BRAND / PAGE TITLE */}
          <div className="min-w-0">
            {isRuntimeConnected ? (
              <>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-400">
                  MODELOPS / WORKSPACE
                </p>

                <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
                  {WORKSPACE_META[activeView].title}
                </h1>
              </>
            ) : (
              <BrandLogo size="page" />
            )}
          </div>

          {/* HEADER RIGHT: HOW TO USE (CONNECTED) OR CONNECTION STATUS (UNCONNECTED) */}
          <div className="flex min-w-0 flex-col items-end gap-1 text-right">

            {isRuntimeConnected && (
              <div className="relative z-30">
                <WorkspaceHowToUse key={activeView} activeView={activeView} />
              </div>
            )}

            {!(status === "connected" && runtime) && (
              <div className="flex items-center">
                <span className={`text-sm font-medium ${statusStyles[status]}`}>
                  ● {statusLabels[status]}
                </span>
              </div>
            )}

            {/* ERROR DIRECTLY UNDER CONNECTION STATUS */}
            {!isRuntimeConnected && error && (
              <div
                role="alert"
                className="max-w-[min(420px,75vw)]"
              >
                <p className="text-xs leading-4 text-red-300/75">
                  {error}
                </p>
              </div>
            )}
          </div>
        </header>

        {/* MOBILE NAVIGATION */}
        {isRuntimeConnected && (
          <MobileWorkspaceNavigation
            activeView={activeView}
            onNavigate={setActiveView}
          />
        )}

        {/* CONNECTED WORKSPACE NOTIFICATIONS */}
        {isRuntimeConnected && error && (
          <div className="mb-5 rounded-xl border border-red-500/20 bg-red-500/[0.05] p-4">
            <p className="text-sm font-semibold text-red-400">
              Something went wrong
            </p>

            <p className="mt-1 text-sm text-slate-400">
              {error}
            </p>
          </div>
        )}

        {isRuntimeConnected && notice && (
          <div className="mb-5 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] p-4">
            <p className="text-sm text-emerald-400">
              {notice}
            </p>
          </div>
        )}

        {/* TWO-COLUMN RUNTIME CONNECTION PAGE (60% / 40% FULL-WIDTH SPLIT) */}
        {!isRuntimeConnected && (
          <section className="grid w-full flex-1 items-center gap-6 py-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-0 lg:py-4">

            {/* LEFT SIDE (60%) — INTRODUCTION AND INSTRUCTIONS */}
            <div className="w-full lg:pr-8">

              <h2 className="text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl xl:text-[42px] xl:leading-[1.15]">
                Your machine learning lifecycle,
                <span className="text-indigo-300">
                  {" "}connected.
                </span>
              </h2>

              <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400 sm:text-[15px]">
                ModelOps brings your complete machine learning
                workflow into one unified workspace. Manage
                datasets, prepare data, train models, register
                versions, deploy models and monitor their
                performance.
              </p>

              {/* CONNECTION INSTRUCTIONS (WITH TOP DIVIDER LINE) */}
              <div className="mt-5 border-t border-white/[0.08] pt-5">

                <h3 className="text-base font-semibold text-slate-200">
                  Get connected
                </h3>

                <p className="mt-0.5 text-xs text-slate-500 sm:text-[13px]">
                  Launch using the startup script or follow the manual steps below.
                </p>

                {/* FIRST STEP — QUICK START SCRIPT */}
                <div className="mt-4 flex gap-3.5 rounded-xl border border-indigo-400/20 bg-indigo-500/[0.06] p-3.5">

                  <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-indigo-400/30 bg-indigo-500/15 text-xs font-bold text-indigo-300">
                    #
                  </div>

                  <div className="min-w-0 flex-1">

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-white sm:text-[15px]">
                        Execute the startup script
                      </h4>

                      <span className="rounded-md border border-indigo-400/25 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                        Quick Start
                      </span>
                    </div>

                    <p className="mt-1 text-xs leading-5 text-slate-400 sm:text-[13px]">
                      Run <code className="text-indigo-300">start-modelops-dev.bat</code> from the project root to start the runtime automatically, or follow the manual steps below.
                    </p>

                  </div>
                </div>

                {/* DIVIDER BETWEEN QUICK START AND MANUAL STEPS */}
                <div className="my-3.5 flex items-center gap-3">
                  <div className="h-px flex-1 bg-white/[0.07]" />
                  <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                    Or follow these steps
                  </span>
                  <div className="h-px flex-1 bg-white/[0.07]" />
                </div>

                <div className="space-y-3.5">

                  {/* MANUAL STEP 1 */}
                  <div className="flex gap-3.5">

                    <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-indigo-400/20 bg-indigo-500/10 text-xs font-bold text-indigo-300">
                      01
                    </div>

                    <div className="min-w-0 flex-1">

                      <h4 className="text-sm font-semibold text-slate-200 sm:text-[15px]">
                        Start the ModelOps runtime
                      </h4>

                      <p className="mt-0.5 text-xs leading-5 text-slate-500 sm:text-[13px]">
                        Make sure Docker Desktop is running,
                        then start the services from the
                        project root.
                      </p>

                      <code className="mt-1.5 block overflow-x-auto rounded-lg border border-white/[0.07] bg-black/25 px-3 py-2 text-xs text-indigo-300">
                        docker compose up -d --build
                      </code>

                    </div>
                  </div>

                  {/* MANUAL STEP 2 */}
                  <div className="flex gap-3.5">

                    <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-indigo-400/20 bg-indigo-500/10 text-xs font-bold text-indigo-300">
                      02
                    </div>

                    <div className="min-w-0 flex-1">

                      <h4 className="text-sm font-semibold text-slate-200 sm:text-[15px]">
                        Retrieve your pairing code
                      </h4>

                      <p className="mt-0.5 text-xs leading-5 text-slate-500 sm:text-[13px]">
                        Retrieve the one-time authentication
                        code generated by the backend.
                      </p>

                      <code className="mt-1.5 block overflow-x-auto rounded-lg border border-white/[0.07] bg-black/25 px-3 py-2 text-xs text-indigo-300">
                        docker compose logs --tail=80 api
                      </code>

                    </div>
                  </div>

                  {/* MANUAL STEP 3 */}
                  <div className="flex gap-3.5">

                    <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-indigo-400/20 bg-indigo-500/10 text-xs font-bold text-indigo-300">
                      03
                    </div>

                    <div className="min-w-0 flex-1">

                      <h4 className="text-sm font-semibold text-slate-200 sm:text-[15px]">
                        Authenticate your browser
                      </h4>

                      <p className="mt-0.5 text-xs leading-5 text-slate-500 sm:text-[13px]">
                        Enter the pairing code in the form
                        and select Pair Local Runtime.
                      </p>

                    </div>
                  </div>

                </div>
              </div>

              {/* FOOTNOTE */}
              <div className="mt-5 border-t border-white/[0.07] pt-3.5">
                <p className="text-xs leading-5 text-slate-600">
                  Your datasets and model artifacts remain in
                  your local ModelOps environment. The frontend
                  communicates with your runtime through
                  authenticated API requests.
                </p>
              </div>

            </div>

            {/* RIGHT SIDE (40%) — CONNECTION FORM (WITH LEFT VERTICAL DIVIDER LINE) */}
            <div className="w-full lg:border-l lg:border-white/[0.08] lg:pl-8">

              <div className="rounded-2xl border border-white/[0.09] bg-[#0d121c] p-6 shadow-2xl shadow-black/20 sm:p-5">

                {/* CARD HEADER */}
                <div className="mb-3">

                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-indigo-400">
                    RUNTIME AUTHENTICATION
                  </p>

                  <h3 className="mt-1.5 text-xl font-bold tracking-tight text-white sm:text-2xl">
                    Connect your workspace
                  </h3>

                  <p className="mt-1.5 text-sm leading-6 text-slate-400">
                    Enter the pairing code generated by your
                    local ModelOps runtime.
                  </p>

                </div>

                {/* PAIRING CODE INPUT */}
                <div>

                  <label
                    htmlFor="pairing-code"
                    className="text-xs font-semibold text-slate-300 sm:text-[13px]"
                  >
                    Runtime pairing code
                  </label>

                  <input
                    id="pairing-code"
                    type="text"
                    value={pairingCode}
                    onChange={(event) =>
                      setPairingCode(
                        event.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9-]/g, "")
                      )
                    }
                    placeholder="XXXXX-XXXXX"
                    maxLength={11}
                    autoComplete="off"
                    spellCheck={false}
                    className="mt-2 w-full rounded-xl border border-white/10 bg-[#080b12] px-4 py-3 font-mono text-base tracking-[0.18em] text-white outline-none transition placeholder:text-slate-700 focus:border-indigo-400/50 focus:ring-2 focus:ring-indigo-500/10"
                  />

                  <p className="mt-2 text-[11px] text-slate-600">
                    The code is generated when the backend runtime starts.
                  </p>

                </div>

                {/* PAIR BUTTON */}
                <button
                  type="button"
                  onClick={handlePair}
                  disabled={
                    status === "connecting" ||
                    pairingCode.replace(/-/g, "").length !== 10
                  }
                  className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {status === "connecting" ? (
                    <>
                      <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                      Connecting...
                    </>
                  ) : (
                    "Pair Local Runtime"
                  )}
                </button>

                {/* REMEMBERED DEVICE */}
                {hasSavedSession && (
                  <>
                    <div className="my-4 flex items-center gap-3">
                      <div className="h-px flex-1 bg-white/[0.07]" />

                      <span className="text-[11px] uppercase tracking-wider text-slate-600">
                        or
                      </span>

                      <div className="h-px flex-1 bg-white/[0.07]" />
                    </div>

                    <button
                      type="button"
                      onClick={handleRestore}
                      disabled={status === "connecting"}
                      className="w-full rounded-xl border border-white/10 px-5 py-3 text-xs font-semibold text-slate-300 transition hover:border-white/20 hover:bg-white/[0.04] disabled:opacity-40 sm:text-[13px]"
                    >
                      Reconnect Remembered Device
                    </button>
                  </>
                )}

                {/* PREVIEW WEBSITE */}

                <div className="mt-3 border-t border-white/[0.07] ">

                  <div className="mb-3">
                    <p className="text-sm py-2 font-semibold text-slate-200">
                      Just exploring ModelOps?
                    </p>
                    <button
                      type="button"
                      onClick={handleEnterPreview}
                      disabled={status === "connecting"}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-400/30 bg-indigo-500/[0.08] px-5 py-3 text-sm font-semibold text-indigo-200 transition hover:border-indigo-400/50 hover:bg-indigo-500/[0.15] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Preview Website

                      <span aria-hidden="true">↗</span>
                    </button>

                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      Explore the platform without starting Docker or
                      connecting a local backend. Preview uses fictional
                      datasets, experiments, models and deployments.
                    </p>
                  </div>



                  <p className="mt-2 text-center text-[10px] text-slate-600">
                    No pairing code or local runtime required.
                  </p>

                </div>

                {/* SECURITY INFORMATION */}
                <div className="mt-5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">

                  <div className="flex items-center gap-2">
                    <span className="size-1.5 rounded-full bg-emerald-400" />

                    <p className="text-xs font-semibold text-slate-300 sm:text-[13px]">
                      Secure local connection
                    </p>
                  </div>

                  <p className="mt-1.5 text-xs leading-5 text-slate-500">
                    Pairing codes are single-use and expire
                    after 10 minutes. Once paired, this browser
                    can restore its remembered device session
                    automatically.
                  </p>

                </div>

              </div>

              {/* CARD FOOTER */}
              <p className="mt-3 text-center text-[11px] text-slate-600">
                ModelOps · Local ML Runtime · v0.1.0
              </p>

            </div>

          </section>
        )}

        {/* CONNECTED WORKSPACE */}

        {isRuntimeConnected && (

          <section className="space-y-8">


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
                <WorkspaceSectionCard
                  eyebrow="DATA MANAGEMENT"
                  title="Dataset workspace"
                  description="Upload CSV datasets, inspect records, analyse column statistics and data quality, prepare training and test data, and reuse saved preprocessing pipelines."
                  imageSrc="/images/modelops-datasets.webp"
                  imageAlt="Dataset ingestion, CSV analysis and data preparation"
                />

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

                        {/* VISUAL DATA PROFILE */}

                        <DatasetProfileCharts
                          profile={selectedProfile}
                        />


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
        {isRuntimeConnected && (

          <footer className="mt-20 border-t border-white/10 pt-6 text-xs text-slate-600">

            ModelOps · Open-source MLOps Platform · v0.1.0

          </footer>
        )}

      </div>

      {status === "connected" && runtime && (
        <MobileRuntimeConnectionControl
          runtime={runtime}
          hasSavedSession={hasSavedSession}
          onForgetDevice={handleForgetDevice}
          onDisconnect={handleDisconnect}
        />
      )}

    </main>

  );

}


export default App;