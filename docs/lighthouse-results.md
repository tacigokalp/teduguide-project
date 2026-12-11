# Accessibility results (B-19, ACC-UI-001)

## Run 2 — 11.12.2026, after the redesign (491 prototype look, new map, Google-Maps-style features)

Lighthouse 12.2.1 · headless Chrome 158 · mobile · accessibility category only
Build: `npm run build:mock`, served locally on port 4173 · `npx vitest run`: 185 passed · `npx playwright test`: 7 passed

| Page | Score | Failing audits | Fixed in this run |
|---|---|---|---|
| `/` (home: search with suggestions, nearby chips) | 100 | none | "TG" logo: white on #ef4444 was 3.76 : 1 → now on #dc2626 (4.8 : 1) |
| `/search?q=D232` | 100 | none | — |
| `/map/D/2` (prototype-style map + "On floor" list) | 100 | none | room tap areas: was 96 (`target-size`) → only rooms drawn ≥ 24 × 24 px are tappable on the map, kept out from under the floor column; every room is also in the list below the map (WCAG 2.5.8 "equivalent control") |
| `/place/86` (D232) | 100 | none | — |
| `/person/1` | 100 | none | — |
| `/position` | 100 | none | — |
| `/settings` | 100 | none | — |
| `/navigate` (opened with `/?to=D232&at=D-0-D032`) | 100 | none | — |
| `/consent` (fresh profile) | 100 | none | — |

Target: 90 or more on every page → **met** (all 100).

**axe (WCAG 2.1 A + AA, serious/critical) in the Playwright run (`e2e/app.spec.ts`, ACC-UI-001):**
consent, home, open suggestion list, route preview, navigation, arrived, settings, map, place, position,
search, admin — **0 violations** after the logo fix. These run on every pull request (B-20,
`.github/workflows/frontend.yml`).

Other accessibility points of the new features:
- Suggestions: the search box keeps its label, `aria-controls` / `aria-activedescendant` point to a
  `listbox`; ↓ ↑ Enter Esc work without a mouse.
- Nearby chips, route options, share, compass, re-centre: real buttons with names; route options and
  compass use `aria-pressed`.
- The schematic and 3D maps are decorative for screen readers (`aria-hidden`); the same information is
  in text: the step card (live region), the route timeline (`aria-label="Route overview"`), the
  "On floor" list and the arrival sentence ("D232 is on your left").
- Colours: all text pairs from `tailwind.config.ts` stay ≥ 4.5 : 1 (table in that file).

### How it was run
Same as run 1: a headless Chrome with its own profile and `--remote-debugging-port=9333`;
`tg.settings` (consent granted, simple map) set in that profile with Playwright; then per page
`lighthouse <url> --only-categories=accessibility --form-factor=mobile --port=9333 --disable-storage-reset`.
Each report's final URL was checked (the shared-route link ends on `/navigate`, as intended).

Still to do by hand: 5 minutes with TalkBack on an Android phone (B-16 / UAT-VOI-001).

---

## Run 1 — 10.11.2026

Lighthouse 12.8.2 · headless Chrome 157 · mobile · accessibility category only
Build: `npm run build:mock`, served with `npx vite preview --outDir dist-mock --port 4173`
Node 22.23.4 · `npm test`: 156 passed before the run

| Page | Score | Failing audits | Issues fixed |
|---|---|---|---|
| `/` (home) | 100 | none | none needed |
| `/search?q=D232` | 100 | none | none needed |
| `/map/D/2` | 100 | none | none needed |
| `/settings` | 100 | none | none needed |
| `/consent` | 100 | none | none needed |
