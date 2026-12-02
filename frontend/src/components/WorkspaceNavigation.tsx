import { useEffect, useLayoutEffect, useRef, useState } from "react";

import {
    WORKSPACE_NAV_GROUPS,
    type WorkspaceNavItem,
    type WorkspaceView,
} from "./workspaceNavgroupMeta";

import type { RuntimeInfo } from "../services/runtime/client";
import BrandLogo from "./BrandLogo";
export type {
    WorkspaceNavItem,
    WorkspaceView,
} from "./workspaceNavgroupMeta";

interface RuntimeConnectionProps {
    runtime: RuntimeInfo;
    hasSavedSession: boolean;
    onDisconnect: () => Promise<void>;
    compact?: boolean;
    onForgetDevice: () => Promise<void>;
}

interface NavigationProps {
    activeView: WorkspaceView;
    onNavigate: (view: WorkspaceView) => void;
    runtime: RuntimeInfo;
    hasSavedSession: boolean;
    onDisconnect: () => Promise<void>;
    onForgetDevice: () => Promise<void>;
}
const SOCIAL_LINKS = [
    {
        label: "GitHub",
        href: "https://github.com/RajeshMondal000",
    },
    {
        label: "LinkedIn",
        href: "https://www.linkedin.com/in/rajesh-mondal000/",
    },
    {
        label: "Portfolio",
        href: "https://rajesh-mondal.pages.dev/",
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
                    ? "px-3 py-2 text-sm"
                    : "w-full px-3 py-2 text-sm",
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

/* ---------------------------------------------
   RUNTIME CONNECTION POPOVER
--------------------------------------------- */

function RuntimeConnectionControl({
    runtime,
    hasSavedSession,
    onDisconnect,
    onForgetDevice,
    compact = false,
}: RuntimeConnectionProps) {
    const [open, setOpen] = useState(false);

    const controlRef = useRef<HTMLDivElement>(null);
    const popoverRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        if (!open) return;

        function positionPopover() {
            const control = controlRef.current;
            const popover = popoverRef.current;
            if (!control || !popover) return;

            const controlRect = control.getBoundingClientRect();
            const popoverRect = popover.getBoundingClientRect();
            const margin = 12;
            const viewportHeight = window.innerHeight;
            const desiredTop = compact
                ? controlRect.top - popoverRect.height - margin
                : controlRect.bottom - popoverRect.height;
            const top = Math.max(
                margin,
                Math.min(
                    desiredTop,
                    viewportHeight - popoverRect.height - margin,
                ),
            );
            const desiredLeft = compact
                ? controlRect.left
                : controlRect.right + 20;
            const left = Math.max(
                margin,
                Math.min(
                    desiredLeft,
                    window.innerWidth - popoverRect.width - margin,
                ),
            );

            popover.style.top = `${top}px`;
            popover.style.left = `${left}px`;
        }

        positionPopover();
        window.addEventListener("resize", positionPopover);
        window.visualViewport?.addEventListener("resize", positionPopover);

        return () => {
            window.removeEventListener("resize", positionPopover);
            window.visualViewport?.removeEventListener("resize", positionPopover);
        };
    }, [compact, open]);

    useEffect(() => {
        if (!open) return;

        function handleOutsideClick(event: PointerEvent) {
            const target = event.target;

            if (
                target instanceof Node &&
                !controlRef.current?.contains(target)
            ) {
                setOpen(false);
            }
        }

        function handleEscape(event: KeyboardEvent) {
            if (event.key === "Escape") {
                setOpen(false);
            }
        }

        document.addEventListener("pointerdown", handleOutsideClick);
        document.addEventListener("keydown", handleEscape);

        return () => {
            document.removeEventListener("pointerdown", handleOutsideClick);
            document.removeEventListener("keydown", handleEscape);
        };
    }, [open]);

    return (
        <div ref={controlRef} className="relative w-full">

            {/* DETAILS POPOVER */}

            {open && (
                <div
                    id="runtime-connection-details"
                    role="dialog"
                    aria-label="Runtime connection details"
                    ref={popoverRef}
                    className={[
                        "fixed left-0 top-0 z-[70] max-h-[calc(100vh-2rem)] overflow-y-auto rounded-xl border border-white/10 bg-[#111925] shadow-2xl shadow-black/50",
                        compact
                            ? "w-[min(290px,calc(100vw-2rem))]"
                            : "w-80",
                    ].join(" ")}
                >

                    {/* POPOVER HEADER */}

                    <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-2">
                        <div className="flex items-center gap-2">
                            <span className="size-2 rounded-full bg-emerald-400" />

                            <p className="text-sm font-semibold text-white">
                                Runtime connection
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => setOpen(false)}
                            aria-label="Close connection details"
                            className="grid size-7 place-items-center rounded-md text-slate-500 transition hover:bg-white/[0.06] hover:text-white"
                        >
                            ×
                        </button>
                    </div>


                    {/* CONNECTION STATUS */}

                    <div className="rounded-lg border border-white/[0.06] bg-emerald-400/[0.035] px-4 py-2">
                        <p className="text-xs font-semibold text-emerald-300">
                            Connected and authenticated
                        </p>

                        <p className="mt-1 text-[10px] text-slate-500">
                            Local ModelOps runtime is available.
                        </p>
                    </div>


                    {/* RUNTIME INFORMATION */}

                    <div className="space-y-3 p-3">

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-600">
                                    Service
                                </p>

                                <p className="mt-1 truncate text-xs text-slate-300">
                                    {runtime.service}
                                </p>
                            </div>

                            <div>
                                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-600">
                                    Version
                                </p>

                                <p className="mt-1 text-xs text-slate-300">
                                    {runtime.version}
                                </p>
                            </div>

                            <div>
                                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-600">
                                    Environment
                                </p>

                                <p className="mt-1 text-xs capitalize text-slate-300">
                                    {runtime.environment}
                                </p>
                            </div>

                            <div>
                                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-600">
                                    Session
                                </p>

                                <p className="mt-1 text-xs text-emerald-300">
                                    Authenticated
                                </p>
                            </div>
                        </div>


                        {/* RUNTIME ID */}

                        <div className="rounded-lg border border-white/[0.06] bg-black/20 p-2">
                            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-600">
                                Runtime ID
                            </p>

                            <p className="mt-2 break-all font-mono text-[10px] leading-5 text-slate-400">
                                {runtime.runtime_id}
                            </p>
                        </div>


                        {/* AUTHENTICATION DETAILS */}

                        <div className="rounded-lg border border-white/[0.06] bg-black/20 p-3">
                            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-600">
                                Authentication
                            </p>

                            <div className="mt-2 flex items-center justify-between gap-3">
                                <span className="text-xs text-slate-300">
                                    Bearer token session
                                </span>

                                <span className="rounded-md bg-emerald-400/[0.08] px-2 py-1 text-[9px] font-semibold text-emerald-300">
                                    Active
                                </span>
                            </div>

                            <div className="mt-3 flex items-center justify-between gap-3">
                                <span className="text-xs text-slate-400">
                                    Remembered device
                                </span>

                                <span
                                    className={[
                                        "text-[10px] font-semibold",
                                        hasSavedSession
                                            ? "text-emerald-300"
                                            : "text-amber-300",
                                    ].join(" ")}
                                >
                                    {hasSavedSession ? "Enabled" : "Unavailable"}
                                </span>
                            </div>

                            <p className="mt-3 text-[10px] leading-4 text-slate-600">
                                Authentication credentials are managed
                                by the browser.
                            </p>
                        </div>


                        {/* DISCONNECT */}

                        <button
                            type="button"
                            onClick={() => {
                                setOpen(false);
                                void onForgetDevice();
                            }}
                            className="w-full rounded-lg border border-white/[0.07] px-4 py-2.5 text-[10px] font-medium text-slate-500 transition hover:border-red-400/20 hover:bg-red-400/[0.04] hover:text-red-300"
                        >
                            Forget this browser
                        </button>

                        <p className="text-center text-[9px] leading-3 text-slate-600">
                            Permanently removes this browser's remembered credentials.
                        </p>

                        <button
                            type="button"
                            onClick={() => {
                                setOpen(false);
                                void onDisconnect();
                            }}
                            className="w-full rounded-lg border border-red-400/20 bg-red-400/[0.04] px-4 py-2.5 text-xs font-semibold text-red-300 transition hover:bg-red-400/10"
                        >
                            Disconnect runtime
                        </button>

                    </div>
                </div>
            )}


            {/* SINGLE CONNECTED BUTTON */}

            <button
                type="button"
                onClick={() => setOpen((current) => !current)}
                aria-expanded={open}
                aria-controls="runtime-connection-details"
                className={[
                    "flex items-center justify-between gap-3 transition",
                    compact
                        ? "rounded-full border border-emerald-400/20 bg-emerald-400/[0.06] px-4 py-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-400/10"
                        : "w-full rounded-xl border border-emerald-400/15 bg-emerald-400/[0.045] px-3 py-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-400/[0.08]",
                ].join(" ")}
            >
                <span className="flex items-center gap-2">
                    <span className="relative flex size-2">
                        <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-30" />
                        <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
                    </span>

                    Connected
                </span>

                <span
                    className={[
                        "text-[10px] text-emerald-400 transition-transform",
                        compact
                            ? open
                                ? "rotate-180"
                                : ""
                            : open
                                ? "rotate-90"
                                : "-rotate-90",
                    ].join(" ")}
                >
                    ▾
                </span>
            </button>

        </div>
    );
}


/* ---------------------------------------------
   DESKTOP SIDEBAR
--------------------------------------------- */

export default function WorkspaceNavigation({
    activeView,
    onNavigate,
    runtime,
    hasSavedSession,
    onDisconnect,
    onForgetDevice,
}: NavigationProps) {
    return (
        <aside className="fixed inset-y-0 left-0 z-40 hidden w-74 flex-col border-r border-white/[0.07] bg-[#0a0f18] lg:flex">

            {/* BRAND */}

            <div className="flex h-20 shrink-0 items-center border-b border-white/[0.07] px-6">
                <BrandLogo size="sidebar" />
            </div>


            {/* NAVIGATION */}

            <nav
                aria-label="Main navigation"
                className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
            >
                {WORKSPACE_NAV_GROUPS.map((group, index) => (
                    <div
                        key={group.label}
                        className={[
                            index === 0
                                ? "pb-3"
                                : "border-t border-white/[0.08] py-2",
                        ].join(" ")}
                    >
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


            {/* SIDEBAR FOOTER */}

            <div className="shrink-0 border-t border-white/[0.07] p-3">

                <RuntimeConnectionControl
                    runtime={runtime}
                    hasSavedSession={hasSavedSession}
                    onDisconnect={onDisconnect}
                    onForgetDevice={onForgetDevice}
                />

                <div className="mt-3 border-t border-white/[0.05] pt-3">
                    <p className="mb-2 px-1 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-600">
                        Connect
                    </p>

                    <div className="grid w-full grid-cols-3 gap-1.5">
                        {SOCIAL_LINKS.map((link) => (
                            <a
                                key={link.label}
                                href={link.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="group relative flex items-center justify-center overflow-hidden rounded-lg bg-white/[0.07] p-[1px] transition-shadow duration-300 hover:shadow-[0_0_14px_rgba(99,102,241,0.28)]"
                            >
                                {/* Rotating boundary glow */}
                                <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute left-1/2 top-1/2 aspect-square w-[220%] -translate-x-1/2 -translate-y-1/2 animate-[spin_3s_linear_infinite] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_230deg,#818cf8_300deg,#38bdf8_340deg,transparent_360deg)] opacity-75 transition-opacity duration-300 group-hover:opacity-100"
                                />

                                {/* Inner surface */}
                                <span className="relative z-10 flex w-full items-center justify-center gap-0.5 whitespace-nowrap rounded-[7px] bg-[#0c121e] px-1.5 py-1.5 text-[10px] font-medium text-slate-400 transition-colors duration-300 group-hover:bg-[#11192b] group-hover:text-indigo-200">
                                    <span>{link.label}</span>
                                    <span className="text-[9px] text-slate-500 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-indigo-300">
                                        ↗
                                    </span>
                                </span>
                            </a>
                        ))}
                    </div>
                </div>

                <p className="mt-3 px-1 text-[9px] text-slate-700">
                    ModelOps · v0.1.0
                </p>
            </div>

        </aside>
    );
}


/* ---------------------------------------------
   MOBILE NAVIGATION
--------------------------------------------- */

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
            className="-mx-5 mb-5 flex gap-2 overflow-x-auto border-b border-white/[0.07] px-5 pb-3 lg:hidden"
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


/* ---------------------------------------------
   MOBILE CONNECTION CONTROL
--------------------------------------------- */

export function MobileRuntimeConnectionControl({
    runtime,
    hasSavedSession,
    onDisconnect,
    onForgetDevice,
}: Omit<RuntimeConnectionProps, "compact">) {
    return (
        <div className="fixed bottom-4 left-4 z-[60] lg:hidden">
            <RuntimeConnectionControl
                runtime={runtime}
                hasSavedSession={hasSavedSession}
                onDisconnect={onDisconnect}
                onForgetDevice={onForgetDevice}
                compact
            />
        </div>
    );
}