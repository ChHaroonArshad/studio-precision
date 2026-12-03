import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { brandLuminance, defaultBrandColors, gymBrandSchema, isBrandColor } from "../src/lib/gyms/branding.ts";

test("branding tokens remain safe and readable on ivory, white and raised surfaces", () => {
  for (const color of [...Object.values(defaultBrandColors), "#702A49", "#234737", "#6C6C6C"]) {
    assert.equal(isBrandColor(color), true);
    for (const surface of ["#F3F0E8", "#FBFAF6", "#FFFEFB", "#FFFFFF"]) {
      assert.ok((brandLuminance(surface) + 0.05) / (brandLuminance(color) + 0.05) >= 4.5);
    }
  }
  for (const bad of ["#FFFFFF", "#818181", "#123", "red", "#12345678", "url(https://example.test)", "#000000; opacity:0", "#000000\n"]) {
    assert.equal(isBrandColor(bad), false, bad);
  }
  const { logo, contact_email: email, contact_phone: phone, tagline } = gymBrandSchema.shape;
  assert.ok(!logo.safeParse("https://example.test/logo.svg").success);
  assert.ok(!email.safeParse("owner@example.test?bcc=external@example.test").success);
  assert.ok(!phone.safeParse("+12025550123;ext=5").success);
  assert.ok(!tagline.safeParse("<img onerror=alert(1)>").success);
});

test("worker serves a generic offline document and never stores or replays private requests", async () => {
  const listeners = new Map();
  const site = "https://studio.example.test";
  const calls = [];
  let selected = "online";
  let claims = 0;
  const online = new Response("Private returned only from network", { headers: { "Cache-Control": "private, no-store" } });
  const forbidden = new Response("Forbidden", { status: 403 });
  const source = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  runInNewContext(source, {
    self: { location: { origin: site }, clients: { async claim() { claims++; } }, addEventListener(type, listener) { listeners.set(type, listener); } },
    URL, Response, get caches() { throw Error("The worker must never use CacheStorage"); },
    async fetch(request, init) {
      calls.push([request, init.cache]);
      if (selected === "offline") throw new TypeError("Network offline");
      return selected === "forbidden" ? forbidden : online;
    },
  });
  const event = (path, method = "GET", mode = "navigate") => {
    let response;
    const request = { url: new URL(path, site).href, method, mode };
    listeners.get("fetch")({ request, respondWith(value) { response = value; } });
    return response;
  };
  let activation;
  listeners.get("activate")({ waitUntil(value) { activation = value; } });
  await activation;
  assert.equal(claims, 1);
  assert.equal(await event("/gyms/private-a/member"), online);
  assert.equal(calls[0][1], "no-store");
  selected = "forbidden";
  assert.equal(await event("/gyms/private-b/member"), forbidden);
  selected = "offline";
  const a = await event("/gyms/private-a/member");
  const b = await event("/gyms/private-b/member?token=secret");
  assert.equal(a.status, 503);
  assert.equal(a.headers.get("cache-control"), "no-store");
  const content = await a.text();
  assert.equal(await b.text(), content);
  assert.match(content, /You’re offline/);
  assert.doesNotMatch(content, /private-a|private-b|secret|Private returned/);
  assert.equal(event("/gyms/private-a/admin", "POST"), undefined);
  assert.equal(event("/gyms/private-a/member?_rsc=payload", "GET", "cors"), undefined);
  assert.equal(event("/rest/v1/rpc/private", "POST", "cors"), undefined);
  assert.equal(event("https://other.example.test/gyms/private-c/member"), undefined);
  assert.equal(calls.length, 4);
  assert.equal(listeners.has("sync"), false);
});
