import { PortalShell } from "@/components/portal/portal-shell";

export function PortalAccessMessage({ unavailable }: { unavailable: boolean }) {
  return (
    <PortalShell>
      <section className="mt-6 max-w-xl">
        <h1 className="type-section-title text-foreground">
          {unavailable ? "Workspace access is temporarily unavailable" : "Workspace access denied"}
        </h1>
        <p className="mt-3 text-base leading-7 text-muted-foreground">
          {unavailable
            ? "Try again later or contact your studio."
            : "Use a workspace listed in your account or contact your studio if you need access."}
        </p>
      </section>
    </PortalShell>
  );
}
