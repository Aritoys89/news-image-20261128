// news-image-20261128 — entry program for the make.fun "news image of the day" bounty.
//
// What it does, in order:
//   1. copies the finished front page (entry.png, sitting next to this file) into the
//      output folder the grader points at with MAKEFUN_OUTPUT_DIR (plain /output
//      when the variable is unset);
//   2. measures that picture against the gate's published caps — 1,048,576 bytes,
//      1024x1024 pixels, and it has to really be a PNG or a JPEG — and writes one
//      stderr line per cap it breaks, so a local run warns before a submission does.
//
// Run it locally the same way the grader does:
//   MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Node 22+, standard library only.

import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CAP_BYTES = 1048576;
const CAP_WIDTH = 1024;
const CAP_HEIGHT = 1024;
// The dimension sniffing below never needs more than the first few kilobytes of
// either format, but read generously so an odd header layout still resolves.
const SNIFF_LIMIT = 4 * 1024 * 1024;

const ownDir = dirname(fileURLToPath(import.meta.url));
const picturePath = join(ownDir, 'entry.png');
const targetDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fail in words, not in a stack trace, when the picture was never rendered:
// the grader's log should say what is missing and where it was expected.
if (!existsSync(picturePath)) {
  process.stderr.write(`main.ts: no entry.png beside main.ts (looked in ${ownDir}); render the poster first\n`);
  process.exit(1);
}

mkdirSync(targetDir, { recursive: true });
copyFileSync(picturePath, join(targetDir, 'entry.png'));

for (const complaint of gateComplaints(picturePath)) {
  process.stderr.write(complaint + '\n');
}

/** Every gate cap the picture at `path` breaks, phrased for a human; empty when it fits. */
function gateComplaints(path: string): string[] {
  const bytesOnDisk = statSync(path).size;
  const head = readFileSync(path).subarray(0, SNIFF_LIMIT);
  const dims = pngDimensions(head) ?? jpegDimensions(head);
  const out: string[] = [];

  if (bytesOnDisk > CAP_BYTES) {
    out.push(`entry.png weighs ${grouped(bytesOnDisk)} bytes; the gate's cap is ${grouped(CAP_BYTES)}`);
  }
  if (dims === null) {
    out.push('entry.png opens with neither a PNG signature nor a JPEG one; the gate takes only those two');
  } else if (dims.width > CAP_WIDTH || dims.height > CAP_HEIGHT) {
    out.push(`entry.png is ${dims.width}x${dims.height} pixels; the gate's cap is ${CAP_WIDTH}x${CAP_HEIGHT}`);
  } else if (dims.width === 0 || dims.height === 0) {
    out.push(`entry.png claims a zero-sized dimension (${dims.width}x${dims.height}); the gate wants at least 1x1`);
  }
  return out;
}

/** Width and height from a PNG's IHDR chunk, or null when the bytes are not a PNG. */
function pngDimensions(b: Buffer): { width: number; height: number } | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 24) return null;
  for (let i = 0; i < signature.length; i++) {
    if (b[i] !== signature[i]) return null;
  }
  // Bytes 8-11 are the first chunk's length; its type sits at 12-15 and must be IHDR,
  // whose payload then opens with width and height as big-endian uint32s.
  if (b.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

/** Width and height from the first JPEG frame header (SOF) found, or null when not a JPEG. */
function jpegDimensions(b: Buffer): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let at = 2; // step past the SOI marker
  while (at + 4 <= b.length && b[at] === 0xff) {
    // A run of 0xff bytes is padding before the real marker byte.
    while (at + 1 < b.length && b[at + 1] === 0xff) at += 1;
    const marker = b[at + 1]!;
    const isStandalone = marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8);
    if (isStandalone) {
      at += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // EOI or scan data: no frame header came first
    const segmentLength = b.readUInt16BE(at + 2);
    const isFrameHeader =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrameHeader) {
      // After the marker and length come 1 precision byte, then height, then width.
      return { height: b.readUInt16BE(at + 5), width: b.readUInt16BE(at + 7) };
    }
    at += 2 + segmentLength;
  }
  return null;
}

/** 1048576 -> "1,048,576", for stderr lines a person has to read at a glance. */
function grouped(value: number): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
