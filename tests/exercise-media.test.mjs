import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { deflateSync } from "node:zlib";
import pg from "pg";
import { mediaRange, readMediaBody, validateMedia, maxMediaBytes } from "../src/lib/exercise-media/validate.ts";

const u32 = (n) => {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(n >>> 0);
  return out;
};

function pngChunk(name, data) {
  const combined = Buffer.concat([Buffer.from(name, "ascii"), data]);
  let checksum = 0xffffffff;
  for (const byte of combined) {
    checksum ^= byte;
    for (let bit = 0; bit < 8; bit++) checksum = (checksum >>> 1) ^ ((checksum & 1) ? 0xedb88320 : 0);
  }
  return Buffer.concat([u32(data.length), combined, u32(checksum ^ 0xffffffff)]);
}

function pngFixture({ width = 2, height = 1, filteredScanline = [0, 32, 44, 36, 170, 152, 86] } = {}) {
  const bytes = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", Buffer.concat([u32(width), u32(height), Buffer.from([8, 2, 0, 0, 0])])),
    pngChunk("IDAT", deflateSync(Buffer.from(filteredScanline))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return bytes;
}

test("validates a synthetic RGB PNG and reports deterministic media metadata", () => {
  const bytes = pngFixture();
  assert.deepEqual(validateMedia("Fixture photo.png", bytes), {
    width: 2, height: 1, seconds: null, size: bytes.length, extension: "png", contentType: "image/png",
    hash: validateMedia("Fixture.png", bytes).hash,
  });
  assert.match(validateMedia("Fixture.png", bytes).hash, /^[a-f0-9]{64}$/);
});

test("rejects executable filenames, incompatible bytes, corrupt images and oversize inputs", () => {
  const bytes = pngFixture();
  for (const name of ["fixture.png.php", "fixture.php.png", "../fixture.png", "fixture.svg", "fixture.mp4"]) {
    assert.throws(() => validateMedia(name, bytes));
  }
  assert.throws(() => validateMedia("fixture.png", Buffer.from("<svg></svg>")));
  assert.throws(() => validateMedia("fixture.png", Buffer.concat([bytes, Buffer.from("appended")])));
  assert.throws(() => validateMedia("fixture.png", bytes.subarray(0, bytes.length - 1)));
  assert.throws(() => validateMedia("fixture.png", pngFixture({ width: 10000 })));
  assert.throws(() => validateMedia("fixture.png", pngFixture({ filteredScanline: [5, 32, 44, 36, 170, 152, 86] })));
  assert.throws(() => validateMedia("fixture.mp4", Buffer.alloc(maxMediaBytes + 1)));
});

test("bounds uploaded request bytes when length is absent and rejects mismatched declared sizes", async () => {
  const valid = pngFixture();
  const request = new Request("http://localhost/test", { method: "POST", body: valid, headers: { "Content-Length": String(valid.length) } });
  assert.deepEqual(await readMediaBody(request), valid);
  const incorrect = new Request("http://localhost/test", { method: "POST", body: valid, headers: { "Content-Length": "1" } });
  await assert.rejects(readMediaBody(incorrect));
  const tooLong = new Request("http://localhost/test", { method: "POST", body: Buffer.alloc(maxMediaBytes + 1) });
  await assert.rejects(readMediaBody(tooLong));
});

test("interprets single playback ranges without disclosing bytes outside the object", () => {
  assert.deepEqual(mediaRange("bytes=3-999", 10), { start: 3, end: 9, partial: true });
  assert.deepEqual(mediaRange("bytes=-2", 10), { start: 8, end: 9, partial: true });
  assert.deepEqual(mediaRange(null, 10), { start: 0, end: 9, partial: false });
  for (const range of ["bytes=-0", "bytes=10-", "bytes=8-2", "bytes=0-1,9-10", "items=1-2"]) assert.equal(mediaRange(range, 10), null);
});

test("the server verifier handles an idle pool error without crashing", async t => {
  const storage = new URL("../src/lib/exercise-media/storage.ts", import.meta.url);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "server-only" && context.parentURL === storage.href) {
        return { url: "data:text/javascript,export%20{}", shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const { confirmStoredMedia } = await import(storage.href);
  const localEnv = { NODE_ENV: "development", STUDIO_EXERCISE_MEDIA: "1",
    STUDIO_EXERCISE_MEDIA_DATABASE_URL: "postgresql://studio_fixture@127.0.0.1:1/media_fixture" };
  const prior = Object.fromEntries(Object.keys(localEnv).map(name => [name, process.env[name]]));
  Object.assign(process.env, localEnv);
  t.after(() => {
    for (const [name, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const query = t.mock.method(pg.Pool.prototype, "query", async () => ({ rows: [{ verified: true }] }));
  const bytes = pngFixture();
  assert.equal(await confirmStoredMedia("synthetic-gym", "synthetic-asset", "synthetic-author", bytes, validateMedia("fixture.png", bytes).hash), true);
  const verifierPool = query.mock.calls[0]?.this;
  assert.ok(verifierPool);
  assert.doesNotThrow(() => verifierPool.emit("error", new Error("synthetic idle disconnect")));
});

test("accepts a two-second Chrome-encoded H.264 fixture and rejects damaged MP4 containers", () => {
  // Four synthetic frames of rectangles, encoded with WebCodecs and muxed into a fast-start MP4.
  const fixture = Buffer.from("AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAKHbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAhN0cmFrAAAAXHRraGQAAAAHAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAKAAAAB4AAAAAAGvbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAD6AAAB9BVxAAAAAAAMGhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABTeW50aGV0aWMgdmlkZW8AAAABV21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAARdzdGJsAAAAj3N0c2QAAAAAAAAAAQAAAH9hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAKAAeABIAAAASAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGP//AAAAKWF2Y0MBQsAK/+EAEmdCwAqMaChF5ZuAhoCDwiEagAEABGjOPIAAAAAYc3R0cwAAAAAAAAABAAAABAAAAfQAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAQAAAABAAAAJHN0c3oAAAAAAAAAAAAAAAQAAACCAAAAQwAAACAAAAAoAAAAFHN0Y28AAAAAAAAAAQAAAq8AAAAUc3RzcwAAAAAAAAABAAAAAQAAARVtZGF0AAAAfmW4AAQJ///4IooAAgJ+OMcAAvJycnJycnJycnXXXXXXXXXXX/8Q/BJFAAEELxAADAFQgABkCJPXXXXXXXXM/1PXXXXXXXXh/AMA4RiAAisQAIjT111111110tdddddddddddddddddf/x/gkigACBX5kIAJk1tbW1tbW1tbXAAAAD9h4AB+QJ4WPeb/4D4LcUAAQUOECCcaEEF8zB0CY4PA2M3/D9gqhBZ3CBdmweBscHQJiIPeLf7O8QeTgKHv4JYAAAAcYeAAvkBHhc/wFD4ChxB/FvLNi37Ig8nAUPfwSQAAACRh4AD+QFeGD/AUPgKHEH8W8s2PefMrErEzEzAg8nAUPgKHBHA=", "base64");
  const result = validateMedia("Synthetic clip.mp4", fixture);
  assert.equal(result.seconds, 2);
  assert.equal(result.width, 160);
  assert.equal(result.height, 120);
  assert.equal(result.contentType, "video/mp4");
  assert.throws(() => validateMedia("Synthetic clip.mp4", fixture.subarray(0, fixture.length - 1)));
  assert.throws(() => validateMedia("Synthetic clip.png", fixture));
});
