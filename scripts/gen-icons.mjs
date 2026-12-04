#!/usr/bin/env node
/**
 * FINORA PWA icon generator (one-shot script — NOT a server).
 *
 * Renders the FINORA coin-orbit mark (adapted from
 * src/components/finora/logo.tsx) into the PNG assets referenced by
 * public/manifest.json:
 *
 *   public/icons/icon-192.png           192x192, "any" purpose, rounded-square bg
 *   public/icons/icon-512.png           512x512, "any" purpose, rounded-square bg
 *   public/icons/icon-maskable-512.png  512x512, "maskable" purpose, full-bleed
 *                                        background with ~20% safe padding (mark
 *                                        occupies 60% of the canvas)
 *
 * Usage: bun scripts/gen-icons.mjs
 */

import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const BG = "#07131D";
const OUT_DIR = path.join(process.cwd(), "public", "icons");

/**
 * The FINORA mark in a 48x48 coordinate space, centered at (24, 24).
 * A tilted orbit ellipse + solid gradient coin core + white rising trend
 * line + growth dot, using the cyan->teal brand gradient.
 */
const MARK = `
    <defs>
      <linearGradient id="finora-grad" x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#42D6C6" />
        <stop offset="1" stop-color="#20C7B7" />
      </linearGradient>
    </defs>
    <!-- tilted orbit ring -->
    <ellipse cx="24" cy="24" rx="19.5" ry="7.4" stroke="url(#finora-grad)" stroke-width="2.2" fill="none" transform="rotate(-32 24 24)" opacity="0.85" />
    <!-- coin core -->
    <circle cx="24" cy="24" r="10.5" fill="url(#finora-grad)" />
    <!-- rising trend line -->
    <path d="M17.6 27.4 L21.2 23.8 L23.6 26.2 L28.9 20.9" stroke="#f8fafc" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none" />
    <!-- trend arrowhead -->
    <path d="M28.9 20.9 l-2.7 0.3 M28.9 20.9 l-0.3 2.7" stroke="#f8fafc" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none" />
    <!-- growth dot riding the orbit -->
    <circle cx="40.5" cy="13.7" r="2.3" fill="#42D6C6" />`;

/**
 * Compose a full icon SVG.
 * @param {number} size      canvas edge in px
 * @param {number} markFrac  fraction of the canvas edge the 48-unit mark occupies
 * @param {boolean} maskable true -> background fully bleeds to the edges (no
 *                           rounded corners), mark kept inside the safe zone
 */
function buildSvg(size, markFrac, maskable) {
  const scale = (size * markFrac) / 48;
  const center = size / 2;
  const background = maskable
    ? `<rect x="0" y="0" width="${size}" height="${size}" fill="${BG}" />`
    : `<rect x="0" y="0" width="${size}" height="${size}" rx="${(size * 0.22).toFixed(1)}" fill="${BG}" />`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  ${background}
  <g transform="translate(${center} ${center}) scale(${scale}) translate(-24 -24)">${MARK}
  </g>
</svg>`;
}

/** Render one SVG to a PNG file; returns the written byte count. */
async function render(svg, fileName) {
  const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
  await writeFile(path.join(OUT_DIR, fileName), png);
  return png.length;
}

const jobs = [
  { fileName: "icon-192.png", size: 192, markFrac: 0.7, maskable: false },
  { fileName: "icon-512.png", size: 512, markFrac: 0.7, maskable: false },
  { fileName: "icon-maskable-512.png", size: 512, markFrac: 0.6, maskable: true },
];

await mkdir(OUT_DIR, { recursive: true });

let failed = false;
for (const job of jobs) {
  try {
    const bytes = await render(buildSvg(job.size, job.markFrac, job.maskable), job.fileName);
    const info = await stat(path.join(OUT_DIR, job.fileName));
    const ok = info.size > 5120;
    if (!ok) failed = true;
    console.log(
      `wrote ${job.fileName}  (${job.size}x${job.size}${job.maskable ? ", maskable" : ""})  ` +
        `${info.size} bytes${ok ? "" : "  WARNING: file is under 5KB"}`
    );
  } catch (error) {
    failed = true;
    console.error(`failed to generate ${job.fileName}:`, error);
  }
}

if (failed) {
  console.error("Icon generation incomplete.");
  process.exitCode = 1;
} else {
  console.log("All FINORA PWA icons generated successfully.");
}
