export type DashboardRow = {
  title: string;
  subtitle: string;
  marker?: string;
  tag?: string;
  tone?: "sage" | "gold" | "neutral";
};

export type DashboardMeasure = {
  label: string;
  value: number;
  max: number;
  detail: string;
  tone?: "sage" | "gold";
};

export type DashboardPanelData = {
  caption?: string;
  rows?: DashboardRow[];
  measures?: DashboardMeasure[];
};

export type DashboardPreview = {
  firstName?: string;
  scope: string;
  feature: { title: string; detail: string };
  metrics: [string, string, string];
  panels: Record<string, DashboardPanelData>;
};
