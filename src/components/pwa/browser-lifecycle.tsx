"use client";

import { useEffect, useSyncExternalStore } from "react";
import { browserSessionMarker } from "@/lib/auth/browser-session";
import { takeInstallPrompt, trackInstallPrompt } from "./install-prompt";

const privatePath = /^\/(account|gyms|platform|update-password)(\/|$)/;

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

    let previouslyPrivate = privatePath.test(window.location.pathname);
    let observedMarker = previouslyPrivate ? browserSessionMarker(document.cookie) : "";
    function checkBrowserSession() {
      if (document.hidden) return;
      const currentPrivate = privatePath.test(window.location.pathname);
      const marker = currentPrivate ? browserSessionMarker(document.cookie) : "";
      if (marker !== observedMarker && previouslyPrivate && currentPrivate) {
        // Another tab can change the account while this document remains mounted.
        document.documentElement.dataset.privateHistory = "hidden";
        window.location.reload();
      }
      observedMarker = marker;
      previouslyPrivate = currentPrivate;
    }

    function protectHistory(event: PageTransitionEvent) {
      if (event.persisted && privatePath.test(window.location.pathname)) {
        document.documentElement.dataset.privateHistory = "hidden";
        if (event.type === "pageshow") window.location.reload();
      }
    }

    window.addEventListener("pagehide", protectHistory);
    window.addEventListener("pageshow", protectHistory);
    window.addEventListener("focus", checkBrowserSession);
    document.addEventListener("visibilitychange", checkBrowserSession);
    const sessionCheck = window.setInterval(checkBrowserSession, 1500);
    return () => {
      window.removeEventListener("beforeinstallprompt", trackInstallPrompt);
      window.removeEventListener("appinstalled", takeInstallPrompt);
      window.removeEventListener("pagehide", protectHistory);
      window.removeEventListener("pageshow", protectHistory);
      window.removeEventListener("focus", checkBrowserSession);
      document.removeEventListener("visibilitychange", checkBrowserSession);
      window.clearInterval(sessionCheck);
    };
  }, []);

  return online ? null : <div className="bg-[#293f35] px-4 py-2 text-center text-sm font-bold text-white" role="status">
    You’re offline. Reconnect before making changes.
  </div>;
}
