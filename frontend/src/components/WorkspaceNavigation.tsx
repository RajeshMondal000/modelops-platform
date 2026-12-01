import {
    WORKSPACE_NAV_GROUPS,
    type WorkspaceNavItem,
    type WorkspaceView,
} from "./workspaceNavgroupMeta";

export type { WorkspaceNavItem, WorkspaceView } from "./workspaceNavgroupMeta";

interface NavigationProps {
    activeView: WorkspaceView;
    onNavigate: (view: WorkspaceView) => void;
    runtimeLabel: string;
}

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
                "flex shrink-0 items-center gap-3 rounded-xl text-left transition",
                compact
                    ? "px-3 py-2.5 text-sm"
                    : "w-full px-3 py-2.5 text-sm",
                active
                    ? "border border-indigo-400/20 bg-indigo-500/15 text-indigo-200"
                    : "border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-slate-200",
            ].join(" ")}
        >
            <span
                className={[
                    "grid size-8 shrink-0 place-items-center rounded-lg text-[10px] font-bold tracking-wide",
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
    runtimeLabel,
}: NavigationProps) {
    return (
        <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-white/[0.07] bg-[#0a0f18] lg:flex">
            {/* Brand */}
            <div className="flex h-20 items-center gap-3 border-b border-white/[0.07] px-6">
                <div className="grid size-10 place-items-center rounded-xl border border-indigo-400/20 bg-indigo-500/15 text-lg font-black text-indigo-300">
                    M
                </div>

                <div>
                    <h1 className="text-lg font-bold tracking-tight text-white">
                        Model<span className="text-indigo-400">Ops</span>
                    </h1>

                    <p className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.18em] text-slate-600">
                        ML Lifecycle Platform
                    </p>
                </div>
            </div>

            {/* Navigation */}
            <nav
                aria-label="Main navigation"
                className="flex-1 space-y-7 overflow-y-auto px-4 py-7"
            >
                {WORKSPACE_NAV_GROUPS.map((group) => (
                    <div key={group.label}>
                        <p className="mb-3 px-3 text-[10px] font-bold tracking-[0.18em] text-slate-600">
                            {group.label}
                        </p>

                        <div className="space-y-1">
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

            {/* Runtime status */}
            <div className="border-t border-white/[0.07] p-4">
                <div className="rounded-xl border border-emerald-400/15 bg-emerald-400/[0.04] p-3">
                    <div className="flex items-center gap-2">
                        <span className="relative flex size-2">
                            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-30" />
                            <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
                        </span>

                        <span className="text-xs font-semibold text-emerald-300">
                            Runtime connected
                        </span>
                    </div>

                    <p className="mt-2 truncate text-[11px] text-slate-500">
                        {runtimeLabel}
                    </p>
                </div>

                <p className="mt-4 px-1 text-[10px] text-slate-600">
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
            className="-mx-5 mb-6 flex gap-2 overflow-x-auto border-b border-white/[0.07] px-5 pb-4 lg:hidden"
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