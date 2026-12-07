#!/usr/bin/env node
/**
 * FINORA PWA icon generator (one-shot script — NOT a server).
 *
 * Renders the original atom mark (adapted from src/components/finora/logo.tsx)
 * into the PNG assets referenced by public/manifest.json:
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

const BG = "#0e1526";
const OUT_DIR = path.join(process.cwd(), "public", "icons");

/**
 * The original atom mark in a 48x48 coordinate space, centered at (24, 24).
 * Two rotated orbit ellipses + core coin + rupee-style currency spark +
 * two orbit particles, stroked with the cyan->teal brand gradient.
 */
const MARK = `
    <defs>
      <linearGradient id="finora-grad" x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#22d3ee" />
        <stop offset="1" stop-color="#2dd4bf" />
      </linearGradient>
    </defs>
    <!-- outer orbits -->
    <ellipse cx="24" cy="24" rx="20" ry="8.5" stroke="url(#finora-grad)" stroke-width="2.4" fill="none" transform="rotate(-30 24 24)" opacity="0.85" />
    <ellipse cx="24" cy="24" rx="20" ry="8.5" stroke="url(#finora-grad)" stroke-width="2.4" fill="none" transform="rotate(30 24 24)" opacity="0.85" />
    <!-- core coin -->
    <circle cx="24" cy="24" r="9.5" fill="${BG}" stroke="url(#finora-grad)" stroke-width="2.4" />
    <!-- currency spark -->
    <path d="M24 17.5v13M20.6 20.5c0-1.6 1.5-2.7 3.4-2.7s3.4 1 3.4 2.8c0 2.2-6.8 2-6.8 4.6 0 1.8 1.6 2.8 3.4 2.8s3.3-1 3.4-2.6" stroke="url(#finora-grad)" stroke-width="1.8" stroke-linecap="round" fill="none" />
    <!-- orbit particles -->
    <circle cx="41.2" cy="14.2" r="2.6" fill="#2dd4bf" />
    <circle cx="6.8" cy="33.8" r="2.6" fill="#22d3ee" />`;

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
