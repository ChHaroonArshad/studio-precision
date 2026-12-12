import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, statfsSync, writeFileSync } from "node:fs";
import { freemem, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const repo = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const temp = realpathSync(tmpdir());
const gib = 1024 ** 3;
// The original 2.65 GiB disk and 1 GiB RAM startup checks are now stricter.
const limits = { diskStartBytes: 4 * gib, ramStartBytes: 3 * gib, diskReserveBytes: 2 * gib };
const free = (path) => { const stats = statfsSync(path); return stats.bavail * stats.bsize; };
const resources = () => ({ workspaceFreeBytes: free(repo), tempFreeBytes: free(temp), availableRamBytes: freemem() });
const samples = [resources()];
for (let sample = 1; sample < 3; sample++) { await delay(2000); samples.push(resources()); }
const enough = samples.every(({ workspaceFreeBytes, tempFreeBytes, availableRamBytes }) =>
  Math.min(workspaceFreeBytes, tempFreeBytes) >= limits.diskStartBytes && availableRamBytes >= limits.ramStartBytes);
console.log(JSON.stringify({ limits, samples, totalRamBytes: totalmem(), enough }));
if (!enough) throw new Error("Integration capacity check failed before starting the fixture.");
if (process.argv[2] === "--preflight") process.exit(0);
assert.equal(process.argv.length, 2, "Unexpected integration runner arguments");
assert.equal(process.platform, "win32", "The guarded npm.cmd launcher needs Windows.");

const scratch = join(repo, ".cache");
mkdirSync(scratch, { recursive: true });
assert.equal(realpathSync(scratch), scratch, "The evidence directory must be within the checkout.");
const evidence = process.env.GITHUB_ACTIONS === "true" ? join(scratch, "studio-integration") : mkdtempSync(join(scratch, "studio-integration-"));
if (process.env.GITHUB_ACTIONS === "true") mkdirSync(evidence);
const diagnosticsFile = join(evidence, "scenarios.jsonl");
writeFileSync(diagnosticsFile, "", { flag: "wx" });
const revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
assert.match(revision, /^[a-f0-9]{40}$/);
// NODE_OPTIONS treats backslashes inside quotes as escapes, including Windows paths.
const transport = join(repo, "scripts", "integration-loopback.cjs").replaceAll("\\", "/");
const system = process.env.SystemRoot;
assert(system, "Windows SystemRoot is required for process supervision.");
const shell = join(system, "System32", "cmd.exe");
const taskkill = join(system, "System32", "taskkill.exe");
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|SYSTEMDRIVE|TEMP|TMP|APPDATA|LOCALAPPDATA|USERPROFILE|OS|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|COMSPEC|PSMODULEPATH|PROGRAMDATA|PROGRAMFILES(?:\(X86\))?|PROGRAMW6432)$/i.test(name)));
const child = spawn(shell, ["/d", "/s", "/c", "npm.cmd run test:auth"], {
  cwd: repo, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  env: { ...env, NODE_OPTIONS: `--max-old-space-size=896 --require "${transport}"`, RAYON_NUM_THREADS: "1", UV_THREADPOOL_SIZE: "2",
    NEXT_TELEMETRY_DISABLED: "1", NPM_CONFIG_UPDATE_NOTIFIER: "false", NPM_CONFIG_USERCONFIG: join(evidence, "empty-npmrc"),
    STUDIO_INTEGRATION_ISOLATED: "1", STUDIO_INTEGRATION_DIAGNOSTICS: diagnosticsFile,
    STUDIO_INTEGRATION_BROWSER_SMOKE: process.env.GITHUB_ACTIONS === "true" && process.env.STUDIO_INTEGRATION_BROWSER_SMOKE === "1" ? "1" : "0" },
});
let spawnFailed = false;
child.on("error", () => { spawnFailed = true; });
let stopReason = null;
let egressDenied = false;
let registryBlocked = 0;
const totals = {};
for (const stream of [child.stdout, child.stderr]) {
  createInterface({ input: stream, crlfDelay: Infinity }).on("line", (line) => {
    if (line.includes("STUDIO_INTEGRATION_EGRESS_DENIED")) egressDenied = true;
    if (line === "STUDIO_INTEGRATION_REGISTRY_BLOCKED") registryBlocked++;
    const tally = line.match(/^(?:ℹ|#) (tests|pass|fail|cancelled|skipped|duration_ms) (\d+(?:\.\d+)?)\s*$/);
    if (tally) totals[tally[1]] = Number(tally[2]);
  });
}
const minimum = { ...samples.at(-1) };
function stop(reason) {
  if (stopReason || !child.pid || child.exitCode !== null) return;
  stopReason = reason;
  try { execFileSync(taskkill, ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore", timeout: 10000 }); }
  catch { child.kill(); }
}
const monitor = setInterval(() => {
  try {
    const current = resources();
    for (const key of Object.keys(minimum)) minimum[key] = Math.min(minimum[key], current[key]);
    if (egressDenied) stop("egress_denied");
    if (Math.min(current.workspaceFreeBytes, current.tempFreeBytes) < limits.diskReserveBytes) stop("disk_reserve");
  } catch {
    stop("resource_monitor_unavailable");
  }
}, 1000);
// Preserve the 900-second test budget. This outer deadline only bounds teardown.
const deadline = setTimeout(() => stop("supervisor_deadline"), 990_000);
const [exitCode] = await new Promise((resolve) => child.once("close", (...args) => resolve(args)));
clearInterval(monitor);
clearTimeout(deadline);
const events = readFileSync(diagnosticsFile, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
const scenarios = events.filter(({ event }) => event === "scenario_finish");
const slowest = events.find(({ event }) => event === "suite_diagnostics")?.slowest ?? [];
const parentAborted = events.some(({ event }) => event === "parent_abort");
const ready = events.some(({ event }) => event === "fixture_ready");
const browserRequested = process.env.GITHUB_ACTIONS === "true" && process.env.STUDIO_INTEGRATION_BROWSER_SMOKE === "1";
const browser = events.find(({event})=>event==="browser_acceptance") ?? {outcome:browserRequested?"not_run":"not_requested"};
const suiteSource = readFileSync(join(repo, "tests", "auth.integration.test.mjs"), "utf8");
const expectedScenarios = [...suiteSource.matchAll(/^  await scenario\("/gm)].length;
assert(expectedScenarios >= 64, "The existing integration scenarios must be preserved.");
const passed = ready && !spawnFailed && !stopReason && !egressDenied && !parentAborted && exitCode === 0 &&
  totals.tests === expectedScenarios + 1 && totals.pass === expectedScenarios + 1 &&
  totals.fail === 0 && totals.cancelled === 0 && totals.skipped === 0 &&
  scenarios.length === expectedScenarios && scenarios.every(({ outcome }) => outcome === "pass") &&
  (!browserRequested || browser.outcome === "pass");
const summary = { revision, node: process.version, limits, minimum, totals, exitCode, spawnFailed, egressDenied, registryBlocked, stopReason,
  parentAborted, ready, scenariosCompleted: scenarios.length, browser, slowest, passed };
writeFileSync(join(evidence, "summary.json"), JSON.stringify(summary, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify(summary, null, 2));
console.log(`Sanitized evidence: ${evidence}`);
if (!passed) process.exitCode = 1;
