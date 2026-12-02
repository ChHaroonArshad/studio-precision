import { AppShell } from "@/components/layout/app-shell";
import { redirect } from "next/navigation";

export default function GymLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  if (process.env.NODE_ENV !== "development") redirect("/account");
  return <AppShell>{children}</AppShell>;
}
