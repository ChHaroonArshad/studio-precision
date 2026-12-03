"use client";

import { ChevronDown, Download } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { hasInstallPrompt, takeInstallPrompt } from "./install-prompt";

export function InstallGuide() {
  const [canPrompt, setCanPrompt] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const helpId = useId();
  useEffect(() => {
    const displayMode = window.matchMedia("(display-mode: standalone)");
    const update = () => { setCanPrompt(hasInstallPrompt()); setInstalled(displayMode.matches); };
    function onInstall() { setCanPrompt(false); setInstalled(true); }
    // Read initial browser state after hydration.
    queueMicrotask(update);
    displayMode.addEventListener("change", update);
    window.addEventListener("studio-install-available", update);
    window.addEventListener("appinstalled", onInstall);
    return () => {
      displayMode.removeEventListener("change", update);
      window.removeEventListener("studio-install-available", update);
      window.removeEventListener("appinstalled", onInstall);
    };
  }, []);

  async function install() {
    const request = takeInstallPrompt();
    if (!request) return;
    setCanPrompt(false);
    try {
      if ((await request.prompt()).outcome === "accepted") setInstalled(true);
    } catch {
      // The browser menu is still available when the interactive prompt expires.
    }
  }

  return installed ? null : <section className="mt-5 rounded-lg border border-border bg-surface-raised text-sm">
    <button aria-controls={helpId} aria-expanded={expanded} onClick={() => setExpanded(!expanded)} type="button"
      className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left font-extrabold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep">
      Install Studio Precision <ChevronDown aria-hidden="true" className={expanded ? "size-4 rotate-180" : "size-4"} />
    </button>
    <div className="space-y-3 px-3 pb-4 text-muted-foreground" hidden={!expanded} id={helpId}>
      <p>Open your gym workspace from your home screen or desktop. Signing in and viewing gym records requires an internet connection.</p>
      {canPrompt ? <Button type="button" variant="secondary" className="min-h-11" onClick={install}><Download aria-hidden="true" />Install app</Button> :
        <p>In a supported browser, choose Install or Add to Home Screen from the browser’s menu.</p>}
      <p>To pick up an app update, finish your work, close all Studio Precision tabs and app windows, then reopen the app.</p>
    </div>
  </section>;
}
