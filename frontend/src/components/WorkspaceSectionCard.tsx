import { useState, type CSSProperties } from "react";

interface Props {
    eyebrow: string;
    title: string;
    description: string;
    imageSrc: string;
    imageAlt: string;
    variant?: "default" | "featured";
}

const DESKTOP_GRADUAL_BLUR_MASK: CSSProperties = {
    maskImage:
        "linear-gradient(to right, black 0%, black 40%, transparent 60%, transparent 100%)",
    WebkitMaskImage:
        "linear-gradient(to right, black 0%, black 40%, transparent 60%, transparent 100%)",
};

function CardBackground({
    src,
    alt,
    featured,
}: {
    src: string;
    alt: string;
    featured: boolean;
}) {
    const [imageFailed, setImageFailed] = useState(false);

    return (
        <div className="pointer-events-none absolute inset-0 -z-10 size-full select-none overflow-hidden rounded-[inherit]">
            {src && !imageFailed ? (
                <>
                    {/* 1. CRISP BASE IMAGE (100% sharp in the right 40% zone) */}
                    <img
                        src={src}
                        alt={alt}
                        loading={featured ? "eager" : "lazy"}
                        onError={() => setImageFailed(true)}
                        className="absolute inset-0 size-full object-cover object-right"
                    />

                    {/* 2A. MOBILE FULL-WIDTH BLUR & TINT (< lg) */}
                    <div className="absolute inset-0 lg:hidden">
                        <img
                            src={src}
                            alt=""
                            aria-hidden="true"
                            className="absolute inset-0 size-full scale-[1.03] object-cover object-right blur-[7px]"
                        />
                        <div className="absolute inset-0 bg-[#080b12]/80" />
                    </div>

                    {/* 2B. DESKTOP 40% BLUR -> 20% GRADUAL FADE -> 40% CLEAR (lg+) */}
                    <div
                        style={DESKTOP_GRADUAL_BLUR_MASK}
                        className="absolute inset-0 hidden lg:block"
                    >
                        <img
                            src={src}
                            alt=""
                            aria-hidden="true"
                            className="absolute inset-0 size-full scale-[1.03] object-cover object-right blur-[8px]"
                        />
                        <div className="absolute inset-0 bg-[#080b12]/80" />
                    </div>
                </>
            ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-[#111b30] via-[#111a2b] to-[#0d1420]">
                    <div
                        className="absolute inset-y-0 right-0 flex w-full flex-col items-center justify-center gap-2 lg:w-[40%]"
                        style={{
                            backgroundImage: [
                                "linear-gradient(rgba(129,140,248,0.055) 1px, transparent 1px)",
                                "linear-gradient(90deg, rgba(129,140,248,0.055) 1px, transparent 1px)",
                                "radial-gradient(ellipse at 50% 50%, rgba(99,102,241,0.16), transparent 70%)",
                            ].join(", "),
                            backgroundSize: "26px 26px, 26px 26px, 100% 100%",
                        }}
                    >
                        <div className="grid size-12 place-items-center rounded-2xl border border-indigo-300/20 bg-indigo-400/[0.08] text-xl text-indigo-300">
                            ▧
                        </div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-200/70">
                            {imageFailed ? "Missing Asset" : "Image Placeholder"}
                        </p>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function WorkspaceSectionCard({
    eyebrow,
    title,
    description,
    imageSrc,
    imageAlt,
    variant = "default",
}: Props) {
    if (variant === "featured") {
        return (
            <section className="relative isolate overflow-hidden rounded-3xl border border-indigo-400/20 px-6 py-5 sm:px-10 sm:py-7 lg:px-12 lg:py-9">
                {/* Full-card background with 40% blur / 20% fade / 40% sharp split */}
                <CardBackground src={imageSrc} alt={imageAlt} featured />

                {/* Foreground text restricted to the first 60% (40% + 20%) */}
                <div className="relative z-10 w-full min-w-0 lg:w-[60%] lg:pr-6">
                    <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-indigo-300 sm:text-xs">
                        {eyebrow}
                    </p>

                    <h2 className="mt-4 text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl xl:text-[42px] xl:leading-[1.12]">
                        {title}
                    </h2>

                    <p className="mt-5 text-sm leading-7 text-slate-300/90 sm:text-base sm:leading-8">
                        {description}
                    </p>
                </div>
            </section>
        );
    }

    return (
        <section className="relative isolate overflow-hidden rounded-2xl border border-indigo-400/15 px-5 py-6 sm:px-8 sm:py-8">
            {/* Full-card background with 40% blur / 20% fade / 40% sharp split */}
            <CardBackground src={imageSrc} alt={imageAlt} featured={false} />

            {/* Foreground text restricted to the first 60% (40% + 20%) */}
            <div className="relative z-10 w-full min-w-0 lg:w-[60%] lg:pr-6">
                <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-indigo-300 sm:text-xs">
                    {eyebrow}
                </p>

                <h2 className="mt-3 text-2xl font-bold leading-tight tracking-tight text-white sm:text-3xl">
                    {title}
                </h2>

                <p className="mt-4 text-sm leading-7 text-slate-300/85 sm:text-[15px] sm:leading-8">
                    {description}
                </p>
            </div>
        </section>
    );
}