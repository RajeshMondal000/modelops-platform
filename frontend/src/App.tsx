
import { useState } from "react";

import {
  pairWithLocalRuntime,
  restoreRuntimeSession,
  disconnectRuntime,
  getRuntimeInfo,
  hasSavedRuntimeSession,
  type RuntimeConnectionStatus,
  type RuntimeInfo,
} from "./services/runtime/client";


function App() {

  const [pairingCode, setPairingCode] = useState("");

  const [status, setStatus] =
    useState<RuntimeConnectionStatus>("disconnected");

  const [runtime, setRuntime] =
    useState<RuntimeInfo | null>(null);

  const [error, setError] = useState<string | null>(null);

  const [hasSavedSession, setHasSavedSession] =
    useState(hasSavedRuntimeSession);


  async function handlePair() {

    setStatus("connecting");
    setError(null);
    setRuntime(null);

    try {

      await pairWithLocalRuntime(pairingCode);

      setPairingCode("");

      const info = await getRuntimeInfo();

      setRuntime(info);
      setStatus("connected");
      setHasSavedSession(true);

    } catch (err) {

      setStatus("error");

      setError(
        err instanceof Error
          ? err.message
          : "Unable to pair with the local runtime."
      );

    }
  }


  async function handleRestore() {

    setStatus("connecting");
    setError(null);

    try {

      await restoreRuntimeSession();

      const info = await getRuntimeInfo();

      setRuntime(info);
      setStatus("connected");

    } catch (err) {

      setStatus("error");

      setHasSavedSession(false);

      setError(
        err instanceof Error
          ? err.message
          : "Unable to restore the runtime session."
      );

    }
  }


  async function handleDisconnect() {

    try {
      await disconnectRuntime();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to disconnect."
      );
    }

    setRuntime(null);
    setStatus("disconnected");
    setHasSavedSession(false);
  }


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

      <div className="mx-auto max-w-6xl px-6 py-10">

        {/* Header */}

        <header className="flex items-center justify-between border-b border-white/10 pb-6">

          <div>

            <h1 className="text-2xl font-bold tracking-tight">

              Model<span className="text-indigo-400">Ops</span>

            </h1>

            <p className="mt-1 text-sm text-slate-500">

              Machine Learning Lifecycle Platform

            </p>

          </div>

          <span className="rounded-full border border-white/10 px-4 py-2 text-xs text-slate-400">

            OPEN SOURCE

          </span>

        </header>


        {/* Welcome */}

        <section className="mt-20">

          <p className="text-sm font-medium uppercase tracking-[0.2em] text-indigo-400">

            Local ML Workspace

          </p>

          <h2 className="mt-4 text-4xl font-bold tracking-tight">

            Your machine learning workspace.

          </h2>

          <p className="mt-4 max-w-2xl leading-7 text-slate-400">

            Manage datasets, experiments, registered models,
            deployments and production monitoring through
            one unified interface.

          </p>

        </section>


        {/* Runtime */}

        <section className="mt-12 max-w-2xl">

          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-7">

            <div className="flex items-center justify-between">

              <div>

                <h3 className="text-lg font-semibold">

                  Local Runtime

                </h3>

                <p className="mt-1 text-sm text-slate-500">

                  Connect your local ModelOps installation.

                </p>

              </div>

              <span className={`flex items-center gap-2 text-sm font-medium ${statusStyles[status]}`}>

                <span className={`h-2.5 w-2.5 rounded-full ${status === "connected"
                    ? "bg-emerald-400"
                    : status === "connecting"
                      ? "animate-pulse bg-yellow-400"
                      : status === "error"
                        ? "bg-red-400"
                        : "bg-slate-500"
                  }`} />

                {statusLabels[status]}

              </span>

            </div>


            {/* Endpoint */}

            <div className="mt-8 rounded-lg border border-white/10 bg-[#080b12] p-4">

              <p className="text-xs uppercase tracking-wider text-slate-500">

                Runtime endpoint

              </p>

              <p className="mt-2 font-mono text-sm text-slate-300">

                http://127.0.0.1:8000

              </p>

            </div>


            {/* Pairing */}

            {status !== "connected" && (

              <div className="mt-7">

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
                    setPairingCode(event.target.value.toUpperCase())
                  }
                  placeholder="XXXXX-XXXXX"
                  maxLength={11}
                  autoComplete="off"
                  spellCheck={false}
                  className="mt-3 w-full rounded-lg border border-white/10 bg-[#080b12] px-4 py-3 font-mono tracking-widest text-white outline-none transition focus:border-indigo-400"
                />

                <button
                  onClick={handlePair}
                  disabled={
                    status === "connecting" ||
                    pairingCode.replace(/-/g, "").length !== 10
                  }
                  className="mt-5 w-full rounded-lg bg-indigo-500 px-5 py-3 font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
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
                    Restore Saved Session
                  </button>

                )}

              </div>

            )}


            {/* Connected */}

            {status === "connected" && runtime && (

              <div className="mt-6 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-5">

                <p className="font-semibold text-emerald-400">

                  Runtime authenticated successfully.

                </p>

                <div className="mt-4 space-y-2 text-sm text-slate-400">

                  <p>
                    Service: {runtime.service}
                  </p>

                  <p>
                    Version: {runtime.version}
                  </p>

                  <p>
                    Environment: {runtime.environment}
                  </p>

                  <p className="break-all">
                    Runtime ID: {runtime.runtime_id}
                  </p>

                  <p>
                    Status: {runtime.status}
                  </p>

                </div>

                <button
                  onClick={handleDisconnect}
                  className="mt-6 w-full rounded-lg border border-red-500/20 px-4 py-3 text-sm font-medium text-red-400 transition hover:bg-red-500/10"
                >
                  Disconnect Runtime
                </button>

              </div>

            )}


            {/* Errors */}

            {error && (

              <div className="mt-5 rounded-lg border border-red-500/20 bg-red-500/5 p-4">

                <p className="text-sm font-medium text-red-400">

                  Connection error

                </p>

                <p className="mt-2 text-sm leading-6 text-slate-400">

                  {error}

                </p>

              </div>

            )}


            {/* Help */}

            <p className="mt-6 text-xs leading-6 text-slate-500">

              Start your local Docker runtime, retrieve the
              pairing code from its logs, and enter it here.
              Your browser may also request permission to
              connect to your local runtime.

            </p>

          </div>

        </section>


        {/* Footer */}

        <footer className="mt-24 border-t border-white/10 pt-6 text-xs text-slate-600">

          ModelOps · Open-source MLOps Platform · v0.1.0

        </footer>

      </div>

    </main>

  );

}


export default App;
