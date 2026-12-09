import { appendFileSync } from "node:fs";
import { channel } from "node:diagnostics_channel";
import { freemem } from "node:os";
import { performance } from "node:perf_hooks";
import { readFile, stat } from "node:fs/promises";

export function nextCompileSpans(trace) {
  const durations = [];
  for (const batch of trace.split(/\r?\n/)) {
    if (!batch.trim()) continue;
    let records;
    try { records = JSON.parse(batch); } catch { continue; } // A stopped worker may leave a partial final line.
    if (!Array.isArray(records)) continue;
    for (const record of records) {
      if (record?.name === "compile-path" && Number.isFinite(record.duration) && record.duration >= 0) durations.push(record.duration);
    }
  }
  return { samples: durations.length, totalMs: Math.round(durations.reduce((total, value) => total + value, 0) / 1000),
    longestMs: durations.length ? Math.round(durations.reduce((max, value) => Math.max(max, value), 0) / 1000) : null };
}

export function integrationDiagnostics(file) {
  const started = performance.now();
  const time = () => Math.round(performance.now() - started);
  const emit = (event, details = {}) => {
    if (file) appendFileSync(file, JSON.stringify({ event, atMs: time(), ...details }) + "\n");
  };
  const pending = new Map();
  const results = [];
  let active;
  const subscriptions = [
    ["create", ({ request }) => {
      pending.set(request, { start: time(), scenario: active });
      if (active) active.requests++;
    }],
    ["headers", ({ request }) => {
      const entry = pending.get(request);
      if (entry?.scenario) entry.scenario.httpToHeadersMs += time() - entry.start;
    }],
    ["trailers", ({ request }) => pending.delete(request)],
    ["error", ({ request, error }) => {
      const entry = pending.get(request);
      if (entry?.scenario) {
        entry.scenario.httpErrors++;
        if (error?.name === "TimeoutError" || error?.code === "UND_ERR_CONNECT_TIMEOUT") {
          emit("http_timeout", { name: entry.scenario.name, elapsedMs: time() - entry.start });
        }
      }
      pending.delete(request);
    }],
  ].map(([name, handler]) => [channel("undici:request:" + name), handler]);
  if (file) for (const [topic, handler] of subscriptions) topic.subscribe(handler);

  return {
    emit,
    scenario: (context, name, run) => {
      context.signal.throwIfAborted();
      return context.test(name, async () => {
        const at = time();
        const metrics = { name, requests: 0, httpErrors: 0, httpToHeadersMs: 0, reportedCompileMs: 0, compileSamples: 0 };
        active = metrics;
        emit("scenario_start", { name, availableRamBytes: freemem() });
        let outcome = "pass";
        try {
          await run();
        } catch (error) {
          outcome = context.signal.aborted ? "cancelled" : error?.code === "ERR_ASSERTION" ? "assertion_failed" : "error";
          throw error;
        } finally {
          const completed = { ...metrics, outcome, durationMs: time() - at, outstandingRequests: pending.size, availableRamBytes: freemem() };
          results.push(completed);
          active = undefined;
          emit("scenario_finish", completed);
        }
      });
    },
    compile(line) {
      if (!file) return;
      const duration = line.replace(/\x1b\[[0-9;]*m/g, "").match(/\bcompile:\s*(\d+(?:\.\d+)?)\s*(ms|s)\b/);
      if (!duration) return;
      const durationMs = Math.round(Number(duration[1]) * (duration[2] === "s" ? 1000 : 1));
      if (active) {
        active.reportedCompileMs += durationMs;
        active.compileSamples++;
      }
      emit("reported_compile", { durationMs, ...(active ? { name: active.name } : {}) });
    },
    async compileTrace(trace) {
      if (!file) return;
      try {
        if ((await stat(trace)).size > 4 * 1024 * 1024) {
          emit("compile_trace", { status: "size_limit" });
          return;
        }
        emit("compile_trace", { status: "read", ...nextCompileSpans(await readFile(trace, "utf8")) });
      } catch {
        emit("compile_trace", { status: "unavailable" });
      }
    },
    finish() {
      emit("suite_diagnostics", {
        outstandingRequests: pending.size,
        slowest: results.sort((left, right) => right.durationMs - left.durationMs).slice(0, 5)
          .map(({ name, durationMs, outcome }) => ({ name, durationMs, outcome })),
      });
      if (file) for (const [topic, handler] of subscriptions) topic.unsubscribe(handler);
    },
    outstanding: () => pending.size,
  };
}
