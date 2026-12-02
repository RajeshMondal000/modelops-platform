interface Props {
    eyebrow: string;
    title: string;
    description: string;
    variant?: "default" | "featured";
}

export default function WorkspaceSectionCard({
    eyebrow,
    title,
    description,
    variant = "default",
}: Props) {
    if (variant === "featured") {
        return (
            <section className="relative isolate overflow-hidden rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-[#111b30] via-[#111a2b] to-[#0d1420] p-6 sm:p-8 lg:p-9">
                {/* Background decoration */}
                <div className="pointer-events-none absolute -right-24 -top-32 -z-10 size-96 rounded-full bg-indigo-500/[0.12] blur-3xl" />

                <div className="relative grid items-center gap-8 lg:grid-cols-[1.08fr_0.92fr] lg:gap-10">

                    {/* Introduction */}
                    <div className="min-w-0">
                        <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-indigo-300">
                            {eyebrow}
                        </p>

                        <h2 className="mt-4 max-w-2xl text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl xl:text-[42px]">
                            {title}
                        </h2>

                        <p className="mt-5 max-w-2xl text-sm leading-7 text-slate-300/80 sm:text-base">
                            {description}
                        </p>
                    </div>


                    {/* IMAGE PLACEHOLDER */}
                    <div
                        role="img"
                        aria-label="Placeholder for the future ModelOps overview illustration"
                        className="relative flex aspect-[16/10] min-h-[200px] w-full items-center justify-center overflow-hidden rounded-2xl border border-dashed border-indigo-300/25 bg-[#090f1c]/70"
                        style={{
                            backgroundImage: [
                                "linear-gradient(rgba(129,140,248,0.055) 1px, transparent 1px)",
                                "linear-gradient(90deg, rgba(129,140,248,0.055) 1px, transparent 1px)",
                                "radial-gradient(ellipse at 50% 45%, rgba(99,102,241,0.17), transparent 68%)",
                            ].join(", "),
                            backgroundSize: "26px 26px, 26px 26px, 100% 100%",
                        }}
                    >
                        {/* Decorative visual elements */}
                        <div className="absolute left-[14%] top-[18%] size-16 rounded-2xl border border-indigo-400/15 bg-indigo-400/[0.05] blur-[1px]" />
                        <div className="absolute bottom-[17%] right-[13%] size-24 rounded-full border border-violet-400/15 bg-violet-400/[0.04]" />
                        <div className="absolute right-[20%] top-[15%] size-3 rounded-full bg-indigo-400/40" />
                        <div className="absolute bottom-[22%] left-[22%] size-2 rounded-full bg-violet-400/50" />

                        <div className="relative z-10 flex flex-col items-center text-center">
                            <div className="grid size-16 place-items-center rounded-2xl border border-indigo-300/20 bg-indigo-400/[0.08] text-2xl text-indigo-300 shadow-lg shadow-indigo-950/30">
                                ▧
                            </div>

                            <p className="mt-4 text-xs font-bold uppercase tracking-[0.18em] text-indigo-200/80">
                                Image placeholder
                            </p>

                            <p className="mt-1 text-[11px] text-slate-500">
                                Overview illustration will be added here
                            </p>
                        </div>

                        <div className="absolute bottom-3 left-4 text-[9px] font-semibold tracking-[0.16em] text-slate-600">
                            MODELOPS / WORKSPACE
                        </div>

                        <div className="absolute right-4 top-3 rounded-md border border-white/[0.07] bg-black/20 px-2 py-1 text-[9px] text-slate-500">
                            VISUAL PREVIEW
                        </div>
                    </div>
                </div>
            </section>
        );
    }

    return (
        <section className="relative isolate overflow-hidden rounded-2xl border border-indigo-400/15 bg-gradient-to-br from-[#111a2b] to-[#0d1420] px-6 py-6 sm:px-7 sm:py-7">
            <div className="pointer-events-none absolute -right-16 -top-24 -z-10 size-64 rounded-full bg-indigo-500/[0.08] blur-3xl" />

            <div className="relative max-w-4xl">
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-300">
                    {eyebrow}
                </p>

                <h2 className="mt-3 text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl">
                    {title}
                </h2>

                <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-400 sm:text-[15px]">
                    {description}
                </p>
            </div>
        </section>
    );
}