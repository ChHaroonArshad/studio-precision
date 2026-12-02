import { receiveSimulatorNotification, simulatorAvailable } from "@/lib/payments/simulator";

export async function POST(request: Request) {
  if (!simulatorAvailable()) return new Response(null, { status: 404 });
  if (!request.headers.get("content-type")?.startsWith("application/json") || !request.body) {
    return new Response(null, { status: 415 });
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 8192) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      chunks.push(part.value);
    }
  } catch {
    return new Response(null, { status: 400 });
  } finally {
    reader.releaseLock();
  }
  const result = await receiveSimulatorNotification({
    body: Buffer.concat(chunks),
    timestamp: request.headers.get("x-studio-timestamp"),
    signature: request.headers.get("x-studio-signature"),
  });
  return Response.json({ outcome: result.status === 200 ? result.outcome : undefined }, {
    status: result.status, headers: { "cache-control": "no-store" },
  });
}
