import { connection } from "next/server";

import { roleForPortal } from "@/config/portals";
import { requireGymRole } from "@/lib/auth/gym-access";
import { readApplicationAccount } from "@/lib/auth/require-user";

export const maxDuration = 30;

const privateHeaders = { "Cache-Control": "private, no-store" };
const encoder = new TextEncoder();

export async function GET(request: Request, { params }: { params: Promise<{ gymId: string; portal: string }> }) {
  await connection();
  if (process.env.STUDIO_INBOX_REALTIME !== "1") return new Response(null, { status: 404, headers: privateHeaders });
  const origin = request.headers.get("sec-fetch-site");
  if (origin && origin !== "same-origin" && origin !== "none") return new Response(null, { status: 403, headers: privateHeaders });
  if (!request.headers.get("accept")?.includes("text/event-stream")) {
    return new Response(null, { status: 406, headers: privateHeaders });
  }
  const { gymId, portal } = await params;
  const role = roleForPortal(portal);
  if (!role) return new Response(null, { status: 404, headers: privateHeaders });
  const access = await requireGymRole(gymId, role);
  if (access.kind !== "authorized") {
    return new Response(null, { status: access.kind === "unavailable" ? 503 : 403, headers: privateHeaders });
  }
  if (request.signal.aborted) return new Response(null, { status: 204, headers: privateHeaders });

  // The verified SSR session stays in this route. The browser receives only a refresh hint.
  const client = access.supabase;
  const gym = access.membership.gymId;
  const { data, error } = await client.auth.getSession();
  if (error || !data.session) return new Response(null, { status: 401, headers: privateHeaders });
  await client.realtime.setAuth(data.session.access_token);
  const channel = client.channel("studio-inbox:" + gym + ":" + role, { config: { postgres_changes_options: { wait: true, timeout: 8000 } } });
  let cleanup: (close?: boolean) => void = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let active = true;
      const enqueue = (message: string) => {
        if (active) controller.enqueue(encoder.encode(message));
      };
      const update = () => enqueue("event: refresh\ndata: {}\n\n");
      const stop = () => cleanup();
      let checking = false;
      const heartbeat = setInterval(async () => {
        if (checking || !active) return;
        checking = true;
        const account = await readApplicationAccount(client);
        checking = false;
        if (account !== "active") stop();
        else enqueue(": heartbeat\n\n");
      }, 5000);
      const lifetime = setTimeout(stop, 22000);
      cleanup = (close = true) => {
        if (!active) return;
        active = false;
        clearInterval(heartbeat);
        clearTimeout(lifetime);
        request.signal.removeEventListener("abort", stop);
        void client.removeChannel(channel);
        if (close) controller.close();
      };
      request.signal.addEventListener("abort", stop, { once: true });
      if (request.signal.aborted) {
        stop();
        return;
      }
      enqueue("retry: 4500\n\n");
      channel
        .on("postgres_changes", { event: "INSERT", schema: "studio_private", table: "inbox_signals", filter: "gym_id=eq." + gym }, update)
        .on("postgres_changes", { event: "UPDATE", schema: "studio_private", table: "inbox_signals", filter: "gym_id=eq." + gym }, update)
        .subscribe(status => {
          if (status === "SUBSCRIBED") update();
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") stop();
        });
    },
    cancel() {
      cleanup(false);
    },
  });
  return new Response(stream, {
    headers: { ...privateHeaders, "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" },
  });
}
