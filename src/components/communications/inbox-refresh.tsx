"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function InboxRefresh({ streamHref }: { streamHref?: string }) {
  const router = useRouter();
  useEffect(() => {
    let refreshedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stream: EventSource | undefined;
    let active = true;
    const refresh = () => {
      if (!active || document.visibilityState !== "visible" || !navigator.onLine) return;
      clearTimeout(timer);
      const wait = 5000 - (Date.now() - refreshedAt);
      if (wait > 0) {
        timer = setTimeout(refresh,wait);
        return;
      }
      refreshedAt = Date.now();
      router.refresh();
    };
    const disconnect = () => {
      stream?.close();
      stream = undefined;
    };
    const connect = () => {
      if (!streamHref || !navigator.onLine || document.visibilityState !== "visible") return;
      if (stream && stream.readyState !== EventSource.CLOSED) return;
      stream = new EventSource(streamHref);
      stream.addEventListener("refresh", refresh);
    };
    const reconnect = () => {
      // Reconcile persisted unread state immediately after connectivity returns.
      refreshedAt = 0;
      refresh();
      connect();
    };
    const visibility = () => {
      if (document.visibilityState !== "visible") {
        disconnect();
        return;
      }
      refresh();
      connect();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", reconnect);
    window.addEventListener("offline", disconnect);
    connect();
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", disconnect);
      disconnect();
    };
  }, [streamHref,router]);
  return null;
}
