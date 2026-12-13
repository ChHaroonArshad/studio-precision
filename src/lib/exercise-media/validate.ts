import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const maxPixels = 4_000_000;
const pngLimit = 2 * 1024 * 1024;
export const maxIdentityImageBytes = 1024 * 1024;
const mp4Limit = 4 * 1024 * 1024;
export const maxMediaBytes = mp4Limit;
const pngChunks = new Set(["IHDR", "IDAT", "IEND", "sRGB", "gAMA", "cHRM", "pHYs"]);
const crcTable = Uint32Array.from({ length: 256 }, (_, seed) => {
  let value = seed;
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});

function bad(): never {
  throw new Error("Unsupported or damaged exercise media.");
}

function pngDimensions(bytes: Buffer) {
  if (!bytes.subarray(0, 8).equals(pngSignature)) bad();
  let offset = 8;
  let width = 0;
  let height = 0;
  let stride = 0;
  let ended = false;
  const parts: Buffer[] = [];
  while (offset < bytes.length && !ended) {
    if (offset + 12 > bytes.length) bad();
    const size = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const end = offset + 8 + size;
    if (end + 4 > bytes.length || !pngChunks.has(type) || (offset === 8) !== (type === "IHDR")) bad();
    let crc = 0xffffffff;
    for (let index = offset + 4; index < end; index++) crc = crcTable[(crc ^ bytes[index]) & 255] ^ (crc >>> 8);
    if (((crc ^ 0xffffffff) >>> 0) !== bytes.readUInt32BE(end)) bad();
    if (type === "IHDR") {
      if (size !== 13) bad();
      width = bytes.readUInt32BE(offset + 8);
      height = bytes.readUInt32BE(offset + 12);
      if (width < 1 || height < 1 || width > 2560 || height > 2560 || width * height > maxPixels) bad();
      const color = bytes[offset + 17];
      if (bytes[offset + 16] !== 8 || ![2, 6].includes(color) || bytes[offset + 18] || bytes[offset + 19] || bytes[offset + 20]) bad();
      stride = width * (color === 2 ? 3 : 4) + 1;
    }
    if (type === "IDAT") parts.push(bytes.subarray(offset + 8, end));
    if (type === "IEND") {
      if (size !== 0) bad();
      ended = true;
    }
    if (parts.length > 512) bad();
    offset = end + 4;
  }
  if (!ended || offset !== bytes.length || !parts.length || !stride) bad();
  const raw = inflateSync(Buffer.concat(parts), { maxOutputLength: stride * height });
  if (raw.length !== stride * height) bad();
  for (let offset = 0; offset < raw.length; offset += stride) if (raw[offset] > 4) bad();
  return { width, height, seconds: null };
}

type Box = { name: string; start: number; end: number };

function boxes(bytes: Buffer, start: number, end: number) {
  const result: Box[] = [];
  for (let offset = start; offset < end;) {
    if (offset + 8 > end || result.length === 256) bad();
    const length = bytes.readUInt32BE(offset);
    if (length < 8 || offset + length > end) bad();
    result.push({ name: bytes.toString("ascii", offset + 4, offset + 8), start: offset + 8, end: offset + length });
    offset += length;
  }
  return result;
}

function only(items: Box[], name: string) {
  const matches = items.filter(item => item.name === name);
  if (matches.length !== 1) bad();
  return matches[0];
}

function inspectMp4(bytes: Buffer) {
  const top = boxes(bytes, 0, bytes.length);
  const ftyp = only(top, "ftyp");
  const mdat = only(top, "mdat");
  const moov = only(top, "moov");
  if (top[0] !== ftyp || moov.end >= mdat.start || mdat.end - mdat.start < 8
    || ftyp.end - ftyp.start < 8 || !["isom", "mp41", "mp42", "avc1"].includes(bytes.toString("ascii", ftyp.start, ftyp.start + 4))
    || top.some(item => !["ftyp", "moov", "mdat", "free", "wide"].includes(item.name))) bad();

  const metadata = boxes(bytes, moov.start, moov.end);
  const duration = only(metadata, "mvhd");
  if (duration.end - duration.start < 20 || bytes[duration.start] !== 0) bad();
  const timescale = bytes.readUInt32BE(duration.start + 12);
  const ticks = bytes.readUInt32BE(duration.start + 16);
  if (!timescale || !ticks || ticks > 30 * timescale) bad();

  let width = 0;
  let height = 0;
  const tracks = metadata.filter(item => item.name === "trak");
  if (tracks.length < 1 || tracks.length > 2) bad();
  const seen = new Set<string>();
  for (const track of tracks) {
    const media = only(boxes(bytes, track.start, track.end), "mdia");
    const parts = boxes(bytes, media.start, media.end);
    const handler = only(parts, "hdlr");
    if (handler.end - handler.start < 12) bad();
    const category = bytes.toString("ascii", handler.start + 8, handler.start + 12);
    if (!["vide", "soun"].includes(category) || seen.has(category)) bad();
    seen.add(category);
    const info = only(parts, "minf");
    const infoParts = boxes(bytes, info.start, info.end);
    const dinf = only(infoParts, "dinf");
    const ref = only(boxes(bytes, dinf.start, dinf.end), "dref");
    if (ref.end - ref.start < 8 || bytes.readUInt32BE(ref.start + 4) !== 1) bad();
    const url = only(boxes(bytes, ref.start + 8, ref.end), "url ");
    if (url.end - url.start !== 4 || bytes.readUInt32BE(url.start) !== 1) bad();

    const samples = only(infoParts, "stbl");
    const tables = boxes(bytes, samples.start, samples.end);
    for (const type of ["stsc", "stsz", "stts"]) only(tables, type);
    const offsets = only(tables, "stco");
    if (offsets.end - offsets.start < 12) bad();
    const count = bytes.readUInt32BE(offsets.start + 4);
    if (!count || offsets.end - offsets.start !== 8 + count * 4) bad();
    for (let index = 0; index < count; index++) {
      const location = bytes.readUInt32BE(offsets.start + 8 + index * 4);
      if (location < mdat.start || location >= mdat.end) bad();
    }
    const desc = only(tables, "stsd");
    if (desc.end - desc.start < 8 || bytes.readUInt32BE(desc.start + 4) !== 1) bad();
    const codecs = boxes(bytes, desc.start + 8, desc.end);
    if (category === "vide") {
      const codec = only(codecs, "avc1");
      if (codec.end - codec.start < 78 || bytes.readUInt16BE(codec.start + 6) !== 1) bad();
      width = bytes.readUInt16BE(codec.start + 24);
      height = bytes.readUInt16BE(codec.start + 26);
      if (!width || !height || width > 1920 || height > 1920 || width * height > 1920 * 1080) bad();
      const config = only(boxes(bytes, codec.start + 78, codec.end), "avcC");
      if (config.end - config.start < 7 || bytes[config.start] !== 1) bad();
    } else {
      const codec = only(codecs, "mp4a");
      if (codec.end - codec.start < 28 || bytes.readUInt16BE(codec.start + 6) !== 1) bad();
      only(boxes(bytes, codec.start + 28, codec.end), "esds");
    }
  }
  if (!width || !height) bad();
  return { width, height, seconds: Math.ceil(ticks / timescale) };
}

export function validateMedia(filename: string, bytes: Buffer) {
  const extension = /^[a-z0-9][a-z0-9 _-]{0,89}\.(png|mp4)$/i.exec(filename)?.[1].toLowerCase();
  if (!extension || !bytes.length || bytes.length > (extension === "png" ? pngLimit : mp4Limit)) bad();
  const dimensions = extension === "png" ? pngDimensions(bytes) : inspectMp4(bytes);
  return { ...dimensions, extension, contentType: extension === "png" ? "image/png" : "video/mp4",
    size: bytes.length, hash: createHash("sha256").update(bytes).digest("hex") };
}

export function validateIdentityPng(bytes: Buffer) {
  if (bytes.length > maxIdentityImageBytes) bad();
  return validateMedia("identity.png", bytes);
}

export async function readMediaBody(request: Request, limit = maxMediaBytes) {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) bad();
  if (!request.body) bad();
  const reader = request.body.getReader();
  const result = Buffer.allocUnsafe(length === null ? limit : Number(length));
  let size = 0;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      const total = size + item.value.byteLength;
      if (total > result.length) {
        await reader.cancel();
        bad();
      }
      result.set(item.value, size);
      size = total;
    }
  } finally {
    reader.releaseLock();
  }
  if (length !== null && size !== Number(length)) bad();
  return result.subarray(0, size);
}

export function mediaRange(header: string | null, size: number) {
  if (header === null) return { start: 0, end: size - 1, partial: false };
  const match = /^bytes=(\d{0,9})-(\d{0,9})$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return start < size && end >= start ? { start, end, partial: true } : null;
}
