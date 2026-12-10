import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
assert(!readdirSync(root).some((name) => /^\.env(?:\.|$)/i.test(name) && name !== ".env.example"),
  "Use a clean checkout without environment files for the synthetic production build.");
const system = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|SYSTEMDRIVE|TEMP|TMP|APPDATA|LOCALAPPDATA|USERPROFILE|OS|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|COMSPEC|PROGRAMDATA|PROGRAMFILES(?:\(X86\))?|PROGRAMW6432)$/i.test(key)));
const transport = fileURLToPath(new URL("./integration-loopback.cjs", import.meta.url)).replaceAll("\\", "/");
const build = spawn(process.execPath, [createRequire(import.meta.url).resolve("next/dist/bin/next"), "build"], {
  cwd: root,
  stdio: ["ignore", "inherit", "pipe"],
  env: {
    ...system,
    NODE_OPTIONS: `--require "${transport}"`,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    APP_ORIGIN: "http://127.0.0.1:3100",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3101",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_synthetic_build_only",
  },
});

let denied = false;
const marker = "STUDIO_INTEGRATION_EGRESS_DENIED";
let tail = "";
build.stderr.setEncoding("utf8");
build.stderr.on("data", (chunk) => {
  const text = tail + chunk;
  denied ||= text.includes(marker);
  tail = text.slice(-marker.length);
  process.stderr.write(chunk);
});
const exitCode = await new Promise((resolve, reject) => {
  build.once("error", reject);
  build.once("close", resolve);
});
assert(!denied, "The production build attempted a non-loopback TCP connection.");
process.exitCode = exitCode ?? 1;
