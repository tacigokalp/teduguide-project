# TEDU Guide — frontend (Area B)

```bash
pnpm install
pnpm dev            # http://localhost:5173, uses the MOCK API until VITE_API_URL is set
pnpm test           # Vitest: 156 unit/component/flow tests
pnpm coverage       # coverage report (target: lines >= 70 %)
pnpm build:mock && pnpm e2e   # Playwright in Chromium (main flow, QR, offline, axe)
pnpm build          # real build with the offline service worker (PWA)
```

Talk to the real backend: create `.env.local` with `VITE_API_URL=https://<backend>/api/v1`.

## Map of the code
| Folder | What | Backlog |
|---|---|---|
| `src/api/` | contract types (Project.md §10.4) + fetch client (timeout, retry, admin token in memory) | B-05 |
| `src/mocks/` | mock API (MSW) with the real D-block rooms and the draft walking graph | B-05 |
| `src/data/` | generated: `campus.D.json` (tools/build_web_data.py), `nav.D.json` (tools/draft_graph.py) | B-03/B-04/B-11 |
| `src/nav/graph.ts` | A*, turn-by-turn steps, projection (same rules as Area A's route engine) | — |
| `src/state/` | navigation state machine, live-navigation rules, settings, NavigationProvider | B-07, B-14 |
| `src/map/FloorMap.tsx` | Leaflet floor map (1 unit = 1 m), route, dot, floor switcher | B-08 |
| `src/features/` | screens: home, search, place/person, map, position, navigate, arrived, consent, settings, admin, author (graph editor) | B-06, B-09, B-12, B-15 |
| `src/services/positioning/` | manual / QR / simulated / WiFi providers, graph cache, map matching | B-13 |
| `src/services/speech.ts` | voice input, spoken steps, vibration | B-16 |
| `src/services/offline.ts` + `vite.config.ts` | last route in IndexedDB, offline banner, service worker | B-17 |
| `e2e/` | Playwright tests incl. axe accessibility | B-19, B-20 |

Rules: no text in components, every text is in `src/i18n/en.json` **and** `tr.json` (UT-UI-002 fails otherwise).
The admin token is kept in memory only; reloading the admin page logs you out on purpose.

Mock admin login: `admin` / `admin123` (mock only).

## Using the real backend (S-07, hybrid mode)

Area A's backend does not have every endpoint yet. In hybrid mode the endpoints it already has go to
the real server and the rest still come from the mock:

1. Start the backend (see `backend/`), filled with the real D-block data:
   `python ../tools/build_seed.py --file ../data/seed/d_block.json` (made by `tools/export_seed.py`).
2. Copy `.env.hybrid.example` to `.env.local` and run `npm run dev`.

`VITE_LIVE_ENDPOINTS` lists what is live (now `health,search`). When the backend gets `POST /query`,
add `query`; see `src/api/live.ts`. Rooms from the backend are matched to the map by their code.
