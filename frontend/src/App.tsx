import { useEffect, useState } from "react";

type ApiStatus = "checking" | "online" | "offline";

interface HealthResponse {
  status: string;
  service: string;
  version: string;
}

function App() {
  const [apiStatus, setApiStatus] = useState<ApiStatus>("checking");
  const [apiVersion, setApiVersion] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function checkApi() {
      try {
        const response = await fetch("/api/v1/health", {
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error("API health check failed");
        }

        const data: HealthResponse = await response.json();

        setApiVersion(data.version);
        setApiStatus("online");
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          return;
        }

        setApiStatus("offline");
      }
    }

    checkApi();

    return () => controller.abort();
  }, []);

  const statusColor = {
    checking: "text-yellow-400",
    online: "text-emerald-400",
    offline: "text-red-400",
  }[apiStatus];

  return (
    <main className="min-h-screen bg-[#080b12] text-slate-100">
      <div className="mx-auto max-w-6xl px-6 py-10">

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
            DEVELOPMENT
          </span>
        </header>

        <section className="mt-20">
          <p className="text-sm font-medium uppercase tracking-[0.2em] text-indigo-400">
            Platform initialization
          </p>

          <h2 className="mt-4 text-4xl font-bold tracking-tight">
            Welcome to ModelOps.
          </h2>

          <p className="mt-4 max-w-xl text-slate-400 leading-7">
            Your centralized environment for managing datasets,
            machine learning experiments, model deployments,
            and production monitoring.
          </p>
        </section>

        <section className="mt-12 grid gap-5 md:grid-cols-2">

          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6">
            <p className="text-sm text-slate-400">
              Backend API
            </p>

            <div className="mt-4 flex items-center gap-3">
              <span className={`h-2.5 w-2.5 rounded-full ${
                apiStatus === "online"
                  ? "bg-emerald-400"
                  : apiStatus === "offline"
                    ? "bg-red-400"
                    : "bg-yellow-400"
              }`} />

              <span className={`font-semibold capitalize ${statusColor}`}>
                {apiStatus}
              </span>
            </div>

            {apiVersion && (
              <p className="mt-3 text-xs text-slate-500">
                API Version: {apiVersion}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6">
            <p className="text-sm text-slate-400">
              Development milestone
            </p>

            <p className="mt-4 text-xl font-semibold">
              Infrastructure initialization
            </p>

            <p className="mt-3 text-xs text-slate-500">
              Establishing the foundation for the ML lifecycle.
            </p>
          </div>

        </section>

        <footer className="mt-24 border-t border-white/10 pt-6 text-xs text-slate-600">
          ModelOps · Open-source MLOps Platform · v0.1.0
        </footer>

      </div>
    </main>
  );
}

export default App;