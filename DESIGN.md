# Design system — "Signal Blueprint"

**Direction:** cool technical utility. Arctic-mist paper, deep navy ink, electric cobalt
primary, icy cyan highlight, teal-green success, Space Grotesk + JetBrains Mono, hard offset
shadows, blueprint grid, crisp corners. Replaced the warm "Paper & Ink" system after the
user asked for a cooler palette matched to a P2P transfer tool.

**Motion:** CSS only (no animation library). Lively on the landing page, restrained in the
product UI. 3D/WebGL: none.

## Tokens (`tailwind.config.js` + `client/src/index.css`)

| Token | Value | Use |
| --- | --- | --- |
| `paper` | `#E9F1F6` | page background (cool mist) |
| `surface` | `#F8FBFD` | cards, inputs, dialogs |
| `ink` | `#0A1B2A` | text, borders, dark sections (deep navy) |
| `ink-soft` | `#31495C` | body copy on paper |
| `muted` | `#526A7D` | mono labels, secondary metadata (4.9:1 on paper) |
| `line` | `#C4D5E1` | dividers, subdued borders |
| `accent` | `#1D55F5` | primary action, highlights (electric cobalt, 5.0:1 on paper) |
| `accent-deep` | `#1239C4` | accent text on paper (7.6:1) |
| `cyan` | `#0A9FC0` | secondary cool accent |
| `moss` | `#0A7258` | success / connected / received (5.2:1 on paper) |
| `sun` | `#7CD4F2` | icy sticker highlight + labels on navy |

- **Type:** Space Grotesk Variable (display + UI, 700 display with -0.035em tracking) ·
  JetBrains Mono Variable (labels, numbers). Self-hosted via `@fontsource`, no external font
  requests (CSP `font-src 'self'`, offline-safe).
- **Elevation:** hard offset navy shadows — `hard-sm` 2px, `hard` 4px, `hard-lg` 7px; buttons
  press into the page on `:active`.
- **Backdrop:** `.blueprint` 24px technical grid of 1px navy lines at ~5.5% opacity.
- **Radii:** 6–12px; QR frame 6px with cobalt corner ticks.
- **Focus:** global `:focus-visible` 2px cobalt outline, 2px offset.

## Components

- `.btn-accent`, `.btn-ink`, `.btn-outline`, `.btn-quiet`, `.btn` — full hover / active /
  disabled states.
- `.surface-card` / `.surface-flat` — bordered surfaces with hard shadows.
- `.field`, `.eyebrow`, `.bar-striped`, `.dot-live`, `.packet`, `.scanline`, `.marquee-track`,
  `.panel-in`, `.reveal`.

## Signature moments

1. Landing hero: live QR to `/app`, animated packet line, marquee ticker, blueprint grid.
2. Landing "How it works": interactive 3-step tab switcher with animated panels.
3. Product UI: pressable hard-shadow buttons, receipt-style verification code, striped
   progress with ETA, live-room dot on the QR card.

`prefers-reduced-motion: reduce` disables marquee, packets, scanline, reveals and stripes.

## Accessibility

- AA contrast: navy on mist (~13:1), ink-soft (~7.5:1), accent-deep (~5:1), teal-green (~4.8:1).
- Focus-visible outlines on every control; dialogs use `role="dialog"` + `aria-modal`.
- Responsive regression test (`tests/e2e/responsive.spec.js`) checks 360 / 390 / 768 / 1280
  for horizontal overflow on landing, app and text pages.
- Modals cap height at 90–92vh and scroll internally on short screens.

## Performance

- CSS-only motion; jsQR is a lazy chunk loaded only when the scanner opens; fonts use
  `font-display: swap`; no runtime UI or animation libraries added.
