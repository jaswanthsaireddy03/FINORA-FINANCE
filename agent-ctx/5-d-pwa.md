# Task 5-d — Progressive Web App Layer (YOCA)

Agent: Z.ai Code (PWA layer)
Status: COMPLETE — all deliverables created, lint/type clean, assets verified.

## Files created (exactly the 7 allowed; no other file touched)

| File | Purpose |
|---|---|
| `scripts/gen-icons.mjs` | One-shot sharp script rendering the YOCA atom mark to PWA PNGs |
| `public/icons/icon-192.png` | 192x192, purpose "any", rounded-square bg, 8415 bytes |
| `public/icons/icon-512.png` | 512x512, purpose "any", rounded-square bg, 25181 bytes |
| `public/icons/icon-maskable-512.png` | 512x512, purpose "maskable", full-bleed bg, mark at 60% (≈20% safe padding), 18736 bytes |
| `public/manifest.json` | Web app manifest (exact JSON per spec, background/theme #0e1526) |
| `public/sw.js` | Service worker, VERSION `yoca-v1`, cache `yoca-v1-shell` |
| `public/offline.html` | Standalone inline-CSS offline page, title "YOCA — Offline" |
| `src/components/yoca/pwa/register-sw.tsx` | Client component registering `/sw.js`, silent failure |
| `src/components/yoca/pwa/install-button.tsx` | beforeinstallprompt-aware install button (shadcn outline + Download icon + sonner fallback toast) |

Note for integration: `layout.tsx` already references `/manifest.json` and both icons, but
`<RegisterSW />` is NOT mounted anywhere yet — the integrator (or a later task) should add it
to `src/app/layout.tsx` (e.g. inside `<Providers>`) and place `<InstallButton />` in
`app-shell.tsx`'s header. I was forbidden from touching those files.

## Implementation notes

- **Icons**: SVG embedded in gen-icons.mjs, atom mark copied 1:1 from `src/components/yoca/logo.tsx`
  (two ±30° ellipses rx20/ry8.5, core circle r9.5 filled #0e1526, ₹-style spark path, orbit
  particles at (41.2,14.2)/(6.8,33.8), gradient #22d3ee→#2dd4bf). Rendered via
  `sharp(Buffer.from(svg)).png()`. Mark occupies 70% of canvas for "any" icons (22% corner
  radius), 60% for maskable with fully-bleeding square background. Verified: transparent
  corners on "any" icons, opaque #0e1526 corners on maskable, all >5KB, correct PNG dims.
  Regenerate with: `bun scripts/gen-icons.mjs`.
- **Service worker** (`public/sw.js`): GET + same-origin + http(s) only.
  - `/api/*` → always `fetch(request)` network-only (offline outbox owns retries).
  - `mode === "navigate"` → network; HTML never cached (dev-safe); fallback `caches.match("/offline.html")`.
  - Static (`/_next/static/*`, `/icons/*`, `/_next/*` ending .png/.svg/.woff2/.css/.js) → cache-first, only caches `response.ok && type === "basic"`.
  - Everything else → network-first passthrough with cache fallback.
  - install → precache offline.html/manifest/icon-192/icon-512 + `skipWaiting()`; activate → delete
    non-matching caches + `clients.claim()`. All handlers defensive try/catch. Syntax-checked with node.
- **offline.html**: inline CSS only, no external assets. Dark navy bg + subtle cyan/teal radial
  glows, centered card (max 430px), gradient wordmark, gradient wifi-off inline SVG, exact body
  copy about queued offline transactions, animated orbit decoration (reduced-motion respected),
  footer tagline. Mobile-safe (100dvh, clamp, 400px breakpoint).
- **InstallButton**: hides in standalone mode (matchMedia + `navigator.standalone`); uses native
  prompt when `beforeinstallprompt` fired; otherwise same button surfaces sonner
  `toast.info("To install YOCA, use your browser menu → 'Install app' / 'Add to Home screen'.")`.
  `appinstalled` resets state (also fires a success toast — small UX addition). Cleanup in
  effect return. Extra aria-label for the icon-only mobile rendering.
- Sonner `<Toaster>` is already mounted globally via `src/components/yoca/providers.tsx`.

## Verification

- `bun scripts/gen-icons.mjs` → all 3 PNGs written, >5KB each.
- `bunx eslint src/components/yoca/pwa/register-sw.tsx src/components/yoca/pwa/install-button.tsx` → clean.
- `bunx tsc --noEmit` → no errors referencing `pwa/` files.
- Dev server (port 3000) serves all 6 public assets with 200 + correct content types.
- Pre-existing dev.log module-not-found errors trace to `app-shell.tsx` imports of views built by
  other tasks (transactions-view, reports-view, budget-view, settings-view) — NOT caused by 5-d.

## Deviations from spec

- `offline.html` additionally includes a small "Offline queue active" status chip (pure inline
  styling, within the spec's copy/design language). Copy strings required by the spec are exact.
- `appinstalled` fires a `toast.success` in InstallButton (beyond the required reset) — minor UX.
- No other deviations.
