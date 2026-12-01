export type WorkspaceView =
    | "overview"
    | "datasets"
    | "lineage"
    | "training"
    | "registry"
    | "deployments"
    | "monitoring";

export interface WorkspaceNavItem {
    id: WorkspaceView;
    label: string;
    code: string;
}

export const WORKSPACE_NAV_GROUPS: {
    label: string;
    items: WorkspaceNavItem[];
}[] = [
        {
            label: "WORKSPACE",
            items: [
                { id: "overview", label: "Overview", code: "OV" },
                { id: "datasets", label: "Datasets", code: "DS" },
                { id: "lineage", label: "Dataset lineage", code: "LN" },
            ],
        },
        {
            label: "MODEL LIFECYCLE",
            items: [
                { id: "training", label: "Training", code: "TR" },
                { id: "registry", label: "Model registry", code: "RG" },
                { id: "deployments", label: "Deployments", code: "DP" },
            ],
        },
        {
            label: "OPERATIONS",
            items: [
                { id: "monitoring", label: "Monitoring", code: "MN" },
            ],
        },
    ];

export const WORKSPACE_META: Record<
    WorkspaceView,
    {
        title: string;
        description: string;
    }
> = {
    overview: {
        title: "Overview",
        description: "Your machine learning lifecycle, in one place.",
    },
    datasets: {
        title: "Datasets",
        description: "Upload, inspect, prepare and manage your data.",
    },
    lineage: {
        title: "Dataset lineage",
        description: "Trace how datasets become trained and deployed models.",
    },
    training: {
        title: "Model training",
        description: "Configure experiments, train models and inspect results.",
    },
    registry: {
        title: "Model registry",
        description: "Manage registered models, versions, aliases and inference.",
    },
    deployments: {
        title: "Deployments",
        description: "Manage model serving instances and deployment health.",
    },
    monitoring: {
        title: "Monitoring",
        description: "Inspect production telemetry and model drift.",
    },
};