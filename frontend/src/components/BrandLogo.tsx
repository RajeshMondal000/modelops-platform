interface Props {
    size?: "sidebar" | "page";
}

export default function BrandLogo({
    size = "sidebar",
}: Props) {
    const isPage = size === "page";

    return (
        <div className="flex items-center gap-2">
            <img
                src="/logo.png"
                alt=""
                aria-hidden="true"
                className={[
                    "shrink-0 object-contain",
                    isPage ? "size-14" : "size-13",
                ].join(" ")}
            />

            <div className="min-w-0">
                <p
                    className={[
                        "font-bold leading-tight tracking-tight text-white",
                        isPage ? "text-2xl" : "text-lg",
                    ].join(" ")}
                >
                    Model<span className="text-indigo-400">Ops</span>
                </p>

                <p
                    className={[
                        "mt-1 font-medium uppercase tracking-[0.18em] text-slate-600",
                        isPage ? "text-[10px]" : "text-[9px]",
                    ].join(" ")}
                >
                    ML Lifecycle Platform
                </p>
            </div>
        </div>
    );
}