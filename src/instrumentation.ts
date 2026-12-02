import type { Instrumentation } from "next";
import { validateServerEnvironment } from "@/lib/supabase/env";

export function register() {
  if (process.env.NODE_ENV === "production" && process.env.NEXT_RUNTIME === "nodejs") validateServerEnvironment();
}

export const onRequestError: Instrumentation.onRequestError = (_error, _request, context) => {
  // Route categories are framework-owned. Raw errors, paths, headers and form body data can contain secrets.
  console.error(JSON.stringify({
    event: "application_request_failed", routeType: context.routeType, routerKind: context.routerKind,
  }));
};
