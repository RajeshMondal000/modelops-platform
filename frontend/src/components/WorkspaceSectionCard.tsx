import type { ReactNode } from "react";

interface Props {
    eyebrow: string;
    title: string;
    description: string;
    action?: ReactNode;
}

export default function WorkspaceSectionCard({
    eyebrow,
    title,
    description,
    action,
}: Props) {
    return (
        <section className="relative isolate overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-br from-[#111a2b] to-[#0d1420] px-5 py-5 sm:px-6 sm:py-6">
            <div className="pointer-events-none absolute -right-16 -top-24 -z-10 size-64 rounded-full bg-indigo-500/[0.09] blur-3xl" />

            <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
                <div className="min-w-0 max-w-3xl">
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-300">
                        {eyebrow}
                    </p>

                    <h2 className="mt-2 text-xl font-bold tracking-tight text-white sm:text-2xl">
                        {title}
                    </h2>

                    <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
                        {description}
                    </p>
                </div>

                {action && (
                    <div className="relative shrink-0">
                        {action}
                    </div>
                )}
            </div>
        </section>
    );
}