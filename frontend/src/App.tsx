import { useState } from "react";

import {
  connectToLocalRuntime,
  type RuntimeHealth,
  type RuntimeConnectionStatus,
} from "./services/runtime/client";


function App() {

  const [apiStatus, setApiStatus] =
    useState<RuntimeConnectionStatus>("disconnected");

  const [runtime, setRuntime] =
    useState<RuntimeHealth | null>(null);

  const [error, setError] =
    useState<string | null>(null);


  async function handleConnect() {

    setApiStatus("connecting");
    setError(null);
    setRuntime(null);

    try {

      const result = await connectToLocalRuntime();

      setRuntime(result);
      setApiStatus("connected");

    } catch (err) {

      setApiStatus("error");

      setError(
        err instanceof Error
          ? err.message
          : "An unexpected connection error occurred."
      );

    }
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


        {/* Runtime connection */}

        <section className="mt-12 max-w-2xl">

          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-7">

            <div className="flex items-center justify-between">

              <div>

                <h3 className="text-lg font-semibold">
                  Local Runtime
                </h3>

                <p className="mt-1 text-sm text-slate-500">
                  Connect to your local ModelOps installation.
                </p>

              </div>

              <span
                className={`flex items-center gap-2 text-sm font-medium ${statusStyles[apiStatus]}`}
              >

                <span
                  className={`h-2.5 w-2.5 rounded-full ${apiStatus === "connected"
                      ? "bg-emerald-400"
                      : apiStatus === "connecting"
                        ? "animate-pulse bg-yellow-400"
                        : apiStatus === "error"
                          ? "bg-red-400"
                          : "bg-slate-500"
                    }`}
                />

                {statusLabels[apiStatus]}

              </span>

            </div>


            <div className="mt-8 rounded-lg border border-white/10 bg-[#080b12] p-4">

              <p className="text-xs uppercase tracking-wider text-slate-500">
                Runtime endpoint
              </p>

              <p className="mt-2 font-mono text-sm text-slate-300">
                http://127.0.0.1:8000
              </p>

            </div>


            <button
              onClick={handleConnect}
              disabled={apiStatus === "connecting"}
              className="mt-6 w-full rounded-lg bg-indigo-500 px-5 py-3 font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
            >

              {apiStatus === "connecting"
                ? "Connecting..."
                : apiStatus === "connected"
                  ? "Reconnect Runtime"
                  : "Connect Local Runtime"}

            </button>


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


            {runtime && (

              <div className="mt-5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-4">

                <p className="font-semibold text-emerald-400">
                  Runtime connected successfully.
                </p>

                <div className="mt-3 space-y-1 text-sm text-slate-400">

                  <p>Service: {runtime.service}</p>

                  <p>Version: {runtime.version}</p>

                  <p>Environment: {runtime.environment}</p>

                </div>

              </div>

            )}


            <p className="mt-5 text-xs leading-6 text-slate-500">
              Your browser may ask permission to connect to
              local services on your computer. Allow the
              connection to continue.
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