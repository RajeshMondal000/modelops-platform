import {
    WORKSPACE_NAV_GROUPS,
    type WorkspaceNavItem,
    type WorkspaceView,
} from "./workspaceNavgroupMeta";

interface NavigationProps {
    activeView: WorkspaceView;
    onNavigate: (view: WorkspaceView) => void;
}

//const LINKEDIN_URL = ""; // Add your exact LinkedIn profile URL here.

const SOCIAL_LINKS = [
    {
        label: "GitHub",
        href: "https://github.com/RajeshMondal000",
    },
    {
        label: "Portfolio",
        href: "https://rajesh-mondal.pages.dev/",
    },
    {
        label: "LinkedIn",
        href: "https://www.linkedin.com/in/rajesh-mondal000/",
    },
];

function NavigationButton({
    item,
    active,
    onClick,
    compact = false,
}: {
    item: WorkspaceNavItem;
    active: boolean;
    onClick: () => void;
    compact?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-current={active ? "page" : undefined}
            className={[
                "flex shrink-0 items-center gap-2.5 rounded-lg text-left transition",
                compact
                    ? "px-2.5 py-1.5 text-xs"
                    : "w-full px-2.5 py-1.5 text-[13px]",
                active
                    ? "border border-indigo-400/20 bg-indigo-500/15 text-indigo-200"
                    : "border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-200",
            ].join(" ")}
        >
            <span
                className={[
                    "grid size-7 shrink-0 place-items-center rounded-md text-[9px] font-bold tracking-wide",
                    active
                        ? "bg-indigo-400/15 text-indigo-300"
                        : "bg-white/[0.04] text-slate-500",
                ].join(" ")}
            >
                {item.code}
            </span>

            <span className="whitespace-nowrap font-medium">
                {item.label}
            </span>
        </button>
    );
}

export default function WorkspaceNavigation({
    activeView,
    onNavigate,
}: NavigationProps) {
    return (
        <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-white/[0.07] bg-[#0a0f18] lg:flex">

            {/* Brand */}
            <div className="flex h-16 shrink-0 items-center gap-3 border-b border-white/[0.07] px-5">
                <div className="grid size-9 place-items-center rounded-lg border border-indigo-400/20 bg-indigo-500/15 text-base font-black text-indigo-300">
                    M
                </div>

                <div>
                    <h1 className="text-base font-bold tracking-tight text-white">
                        Model<span className="text-indigo-400">Ops</span>
                    </h1>

                    <p className="mt-0.5 text-[9px] font-medium uppercase tracking-[0.16em] text-slate-600">
                        ML Lifecycle Platform
                    </p>
                </div>
            </div>

            {/* Navigation */}
            <nav
                aria-label="Main navigation"
                className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4"
            >
                {WORKSPACE_NAV_GROUPS.map((group) => (
                    <div key={group.label}>
                        <p className="mb-2 px-2 text-[9px] font-bold tracking-[0.17em] text-slate-600">
                            {group.label}
                        </p>

                        <div className="space-y-0.5">
                            {group.items.map((item) => (
                                <NavigationButton
                                    key={item.id}
                                    item={item}
                                    active={activeView === item.id}
                                    onClick={() => onNavigate(item.id)}
                                />
                            ))}
                        </div>
                    </div>
                ))}
            </nav>

            {/* Social links and footer */}
            <div className="shrink-0 border-t border-white/[0.07] px-4 py-3">
                <p className="mb-2 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-600">
                    Connect
                </p>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {SOCIAL_LINKS.map((link) => (
                        <a
                            key={link.label}
                            href={link.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] font-medium text-slate-500 transition hover:text-indigo-300"
                        >
                            {link.label}
                            <span className="ml-1 text-[9px]">↗</span>
                        </a>
                    ))}
                </div>

                <p className="mt-3 text-[9px] text-slate-700">
                    ModelOps · v0.1.0
                </p>
            </div>
        </aside>
    );
}

export function MobileWorkspaceNavigation({
    activeView,
    onNavigate,
}: {
    activeView: WorkspaceView;
    onNavigate: (view: WorkspaceView) => void;
}) {
    const items = WORKSPACE_NAV_GROUPS.flatMap(
        (group) => group.items,
    );

    return (
        <nav
            aria-label="Mobile workspace navigation"
            className="-mx-5 mb-4 flex gap-2 overflow-x-auto border-b border-white/[0.07] px-5 pb-3 lg:hidden"
        >
            {items.map((item) => (
                <NavigationButton
                    key={item.id}
                    item={item}
                    active={activeView === item.id}
                    onClick={() => onNavigate(item.id)}
                    compact
                />
            ))}
        </nav>
    );
}