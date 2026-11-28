import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { RoleDashboardLoading } from "@/components/role-dashboard/dashboard-shell";
import { RoleDashboard } from "@/components/role-dashboard/role-dashboard";
import { roleDashboardPreviews } from "@/components/role-dashboard/preview-data";

export const metadata: Metadata = { title: "Dashboard preview", robots: { index: false, follow: false } };

type Props = { params: Promise<{ role: string }> };

async function PreviewContent({ params }: Props) {
  const { role } = await params;
  if (role !== "trainer" && role !== "member" && role !== "super-admin") notFound();
  const preview = roleDashboardPreviews[role];
  return <RoleDashboard firstName={preview.firstName} preview={preview} role={role} scope={preview.scope} />;
}

export default function DashboardPreviewPage(props: Props) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense fallback={<RoleDashboardLoading />}><PreviewContent {...props} /></Suspense>;
}
