"use client";

import { useEffect, useSyncExternalStore } from "react";
import { takeInstallPrompt, trackInstallPrompt } from "./install-prompt";

function subscribeOnline(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

export function BrowserLifecycle() {
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  useEffect(() => {
    window.addEventListener("beforeinstallprompt", trackInstallPrompt);
    window.addEventListener("appinstalled", takeInstallPrompt);
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator && window.isSecureContext) {
      void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
        // Installation and offline fallback depend on browser support. Online use still works.
      });
    }

    function protectHistory(event: PageTransitionEvent) {
      const path = window.location.pathname;
      if (event.persisted && /^\/(account|gyms|platform|update-password)(\/|$)/.test(path)) {
        document.documentElement.dataset.privateHistory = "hidden";
        if (event.type === "pageshow") window.location.reload();
      }
    }

    window.addEventListener("pagehide", protectHistory);
    window.addEventListener("pageshow", protectHistory);
    return () => {
      window.removeEventListener("beforeinstallprompt", trackInstallPrompt);
      window.removeEventListener("appinstalled", takeInstallPrompt);
      window.removeEventListener("pagehide", protectHistory);
      window.removeEventListener("pageshow", protectHistory);
    };
  }, []);

  return online ? null : <div className="bg-[#293f35] px-4 py-2 text-center text-sm font-bold text-white" role="status">
    You’re offline. Reconnect before making changes.
  </div>;
}
