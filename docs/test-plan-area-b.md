# TEDU Guide — Test Plan, Area B (Frontend & map data)

**Author:** Fatima Nasir Muhammad · **For:** Test Plan Report, due 20.11.2026 (Taci merges the three areas into one PDF)
**Test IDs** follow §14.2 of Project.md and the *Tests* sheet of Backlog v4.

## 1. Scope

Area B covers the user interface (React web app, also packaged as an Android APK), the floor-plan map, the
navigation state machine and live-navigation loop, offline mode, voice/vibration, accessibility, the admin
screens, and the map data made from the official wayfinding PDFs (floor pictures, room lists, walking graph).

Requirements covered: FR-06 (interactive floor plan), FR-09 (voice mode, UI part), FR-10 (offline 30–90 s),
FR-11 (vibration), FR-08 (admin UI), NFR-04 (usable by first-timers on any device), NFR-07 (modular frontend),
WCAG 2.1 AA.

## 2. Test levels and tools

| Level | Tool | Where | How to run |
|---|---|---|---|
| Unit / component | Vitest + Testing Library (jsdom) | `frontend/src/**/*.test.ts(x)` | `cd frontend && pnpm test` |
| Data (Python) | pytest | `tools/tests/` | `pytest tools/tests -q` |
| Graph check | `tools/graph_check.py` | `data/nav/D.json` | `python tools/graph_check.py --block D` |
| End-to-end (browser) | Playwright, Chromium, Pixel 7 profile | `frontend/e2e/` | `pnpm build:mock && pnpm e2e` |
| Accessibility | axe-core (in Playwright) + Lighthouse + TalkBack | `frontend/e2e/app.spec.ts` | as E2E; Lighthouse in Chrome DevTools |
| Acceptance / field | manual, on campus | — | checklists below |

**Test data.** Until Area A's backend is live, every frontend test runs against a **mock API** (MSW,
`frontend/src/mocks/`) that answers exactly like the API contract (Project.md §10.4). The mock uses the
**real** D-block rooms extracted from the official PDFs and the draft walking graph, so results look like the
real system. When the backend is deployed, the end-to-end tests are repeated against it (S-07, S-10).

**Pass criterion for the whole area:** all unit/component and E2E tests green in CI; frontend line coverage
≥ 70 %; no serious or critical axe violation; Lighthouse accessibility ≥ 90.

## 3. Test cases

Status as of 10.11.2026. "Pass" = automated test exists and passes; the file is given so the jury can check it.

### UT-UI-001 — Home screen renders with design tokens (B-02)
- **What:** the Home screen renders, uses the design-system colours, and the EN/TR switch works.
- **How:** Vitest component test `src/features/home/HomeScreen.test.tsx`.
- **Steps:** render Home → check heading, search box, quick actions → check classes `bg-bg`, `text-text`, `bg-redStrong` → press the language button → check the Turkish heading and `<html lang="tr">` → switch back.
- **Expected:** renders without errors; tokens applied; language changes both ways; the brand name keeps English capitalisation in Turkish (no "GUİDE").
- **Status:** Pass (4 tests).

### UT-UI-002 — i18n keys (B-02)
- **What:** every text key exists in both `en.json` and `tr.json`, and no text is empty.
- **How:** Vitest `src/i18n/i18n.test.ts`.
- **Expected:** identical key sets (178 keys); no empty strings.
- **Status:** Pass.

### UT-DATA-002 — Room extraction from the PDFs (B-04)
- **What:** `tools/extract_rooms.py` on the D-block wayfinding PDF.
- **How:** pytest `tools/tests/test_extract_rooms.py` (PyMuPDF).
- **Expected:** floor 2 gives 24 rooms; D232 = "D232 Numaralı Sınıf / Class Number D232", type classroom; plan markers = legend rows on every floor; ground-floor marker correction gives amphis D026–D032 in the four big east rooms; every room has a Turkish and an English name.
- **Status:** Pass (16 tests).

### UT-UI-003 — Search screen with the mock API (B-05)
- **What:** the Search screen shows results coming from the (mock) API.
- **How:** Vitest `src/features/search/SearchScreen.test.tsx`.
- **Cases:** "where is d 232" → D232 via the fast path; "capin" → Prof. Çapın (Turkish folding); "library" → the library, **not** the person "Yağmur Ar" (prototype bug 11); unknown text → "Nothing found" message.
- **Expected:** correct results list for each case.
- **Status:** Pass (4 tests).

### UT-UI-005 — Navigation reducer table (B-07)
- **What:** the navigation state machine (IDLE, PROCESSING, ROUTE_READY, NAVIGATING, ARRIVED, REROUTING, ERROR).
- **How:** Vitest table test `src/state/navigation.test.ts`: every (state, action) pair, 7 × 9 = 63 cells, plus detail tests.
- **Expected:** each pair gives the next state of the diagram, or is ignored (same object returned); reaching the last step gives ARRIVED; a failed reroute keeps the old route and shows a warning; RESET always returns to the initial state.
- **Status:** Pass (70 tests).

### UT-UI-004 — Route layer on FloorMap (B-08)
- **What:** the map draws the route correctly.
- **How:** Vitest `src/map/FloorMap.test.tsx` (Leaflet in jsdom).
- **Expected:** one polyline per floor of the route (consecutive steps joined); no route line on a floor the route does not use; the floor picture is shown; the user's dot only on the user's floor.
- **Status:** Pass (5 tests).

### UT-DATA-001 — graph_check on the D-block graph (B-11, A-16; shared with Taci)
- **What:** the walking graph is usable.
- **How:** `python tools/graph_check.py --block D` (also run in CI).
- **Expected:** no edge points to a missing node; every room on a drawn floor has a door node; every door is reachable; every floor has stairs or a lift; route D032 → D232 exists.
- **Status:** Pass on the **draft** graph (floors 0–3). Must be re-run after B-11 (final graph, all floors) and after the S-09 campus check.

### UT-POS-004 — MapMatcher.snap on a 6-node graph (B-13)
- **What:** a position fix is put on the nearest corridor.
- **How:** Vitest `src/services/positioning/positioning.test.ts`.
- **Expected:** a point ≤ 4 m from a corridor is snapped onto it; a point > 4 m away is left unchanged; only corridors of the same floor are used.
- **Status:** Pass.

### E2E-NAV-001 — Search → choose result (S-07, B-09; shared with Taci)
- **What:** search, choose a result, see its detail page.
- **How:** Vitest flow tests (`src/test/flows/screens.test.tsx`) against the mock; **repeat against the live backend in S-07**.
- **Expected:** the detail screen of the chosen room/person is shown (e.g. D207 shows Prof. Çapın).
- **Status:** Pass with mock · Not run with live API.

### E2E-NAV-002 — Search → route preview → start → arrived (S-10, B-12; shared with Taci)
- **What:** the full navigation flow.
- **How:** Playwright `e2e/app.spec.ts` (real Chromium, phone screen) + Vitest `src/test/flows/navigation.flow.test.tsx`.
- **Steps:** set position with a QR link at D032 → search D232 → Navigate → preview shows "floors G → 1 → 2" and the route line → Start → Next step until the end.
- **Expected:** the flow completes; the route is drawn on the map; the Arrived screen is shown.
- **Status:** Pass with mock · Not run with live API (S-10).

### E2E-POS-001 — QR sticker scan (B-13)
- **What:** a QR sticker moves the dot to the sticker's place.
- **How:** Playwright (`?at=D-2-D232` link form) + Vitest (typed code `tg:v1:D:2:D232`, payload parser for `tg:v1:…`, `D-0-D032` and URL forms).
- **Expected:** position = the sticker's door node; home shows "Your position: floor 2"; the `?at=` parameter is removed from the address.
- **Status:** Pass. Camera scanning itself (BarcodeDetector / jsQR) is checked by hand on a phone with a printed sticker (manual, before S-15).

### E2E-NAV-003 — Simulated walk along a route (B-14)
- **What:** live navigation without touching the screen.
- **How:** Vitest flow test: a simulated walk (`SimulatedProvider`) replays the route D032 → D232 point by point.
- **Expected:** steps advance automatically (more than 3 steps seen), the floor changes after the stairs, ARRIVED is reached by itself.
- **Status:** Pass. Related unit tests (`src/state/liveNavigation.test.ts`): median smoothing ignores one wild jump; a floor change needs 2 agreeing fixes; OFF_ROUTE only after 2 fixes > 6 m away.

### E2E-ADM-001 — Rename a room in the admin UI (B-15)
- **What:** an admin change is visible at once.
- **How:** Vitest flow test `src/test/flows/app.flow.test.tsx`.
- **Steps:** log in → filter D232 → Edit → rename → Save → search D232.
- **Expected:** the new name is returned by Search immediately; an audit-log row (update, locations, admin) exists; the token is **not** in browser storage; a wrong password is refused.
- **Status:** Pass with mock · repeat with the live backend after A-18.

### E2E-OFF-001 — Go offline during a route (B-17)
- **What:** FR-10, 30–90 s without network.
- **How:** Playwright `context.setOffline(true)` during navigation; Vitest test for the "show my last route" fallback (IndexedDB); a separate check of the real build's service worker.
- **Expected:** the offline banner appears; the route and the steps keep working; when `/route` cannot be reached, the last saved route can be shown; after an offline reload the real build still opens and the floor pictures still load from the cache.
- **Status:** Pass.

### ACC-UI-001 — Accessibility, axe + Lighthouse (B-19)
- **What:** WCAG 2.1 AA on the main screens.
- **How:** axe-core in Playwright on Consent, Home (EN and TR), Search, Route preview, Navigation, Map, Settings, Admin login; Lighthouse accessibility audit in Chrome DevTools; 5 minutes with TalkBack.
- **Expected:** no serious or critical axe violation; Lighthouse accessibility ≥ 90; buttons have names, focus is visible, touch targets ≥ 44 px, contrast ≥ 4.5:1.
- **Status:** axe Pass (9 screens) · Lighthouse and TalkBack: Not run (manual).
- **Note:** contrast values were measured: `text3 #808aa0` ≥ 4.7:1 on all backgrounds (the prototype's `#4e5668` was 2.7:1); white text only on `#dc2626` (4.8:1).

### UAT-VOI-001 — Voice query + spoken instruction on Android Chrome (B-16, manual)
- **What:** ask by voice, hear the next step.
- **Steps:** Android phone, Chrome → Settings: Spoken instructions on → Home: mic → say "D232 nerede" → Navigate → Start.
- **Expected:** the question is understood (search shows D232); each new step is spoken in the chosen language; the phone vibrates once for left, twice for right.
- **Status:** Pass on 26.12 in the Android app (native speech plugins SpeechInput/SpeechOutput): voice question and spoken steps work. Vibration at turns not checked yet. Logic also unit-tested (`src/services/speech.test.ts`).

### FLD-APK-001 — Install the APK on an Android phone (S-14; shared with Elif)
- **Expected:** the APK installs; the app opens and works like the website. **Status:** Pass (26.12). Found and fixed on the way: empty VITE_API_URL in CI (map/search empty), no service worker in the app (fetch mock), mic and spoken steps (native plugins).

### FLD-NAV-001 — Walk off route on campus with the APK (S-15; shared)
- **Expected:** a new route is requested after 2 off-route fixes (> 6 m). **Status:** Not run. (The rule is unit-tested in `liveNavigation.test.ts`.)

### E2E-NLP-001, FLD-POS-003, UAT-USR-001 (shared with Taci and Elif)
Area B's part: the screens that show the results (search results, map, steps) and the usability-test tasks
("find D232") with timing and the SUS questionnaire. **Status:** Not run (need the live NLP / WiFi model / field day).

## 4. Results summary (10.11.2026)

| | |
|---|---|
| Vitest (frontend) | 156 tests, 156 passed |
| Frontend coverage | lines 84 %, branches 80 %, functions 68 % (target: lines ≥ 70 %) |
| Playwright (browser) | 4 tests, 4 passed (incl. axe on 9 screens) |
| pytest (data tools) | 16 tests, 16 passed |
| graph_check | OK on the draft graph |
| Manual / field | not run yet (UAT-VOI-001, Lighthouse/TalkBack, FLD-*, UAT-USR-001) |

## 5. Known limits of these tests

- The mock API mimics the contract; behaviour of the real backend (speed, database, OpenAI) is tested by Areas A and C and again in the integration steps S-07, S-10, S-12.
- The walking graph is a **draft** made from the plans; its doors and step-free flags must be checked on campus (S-09) before the field tests.
- The scale (0.065 m per PDF point) and the alignment of floors −2, −1 and 4 are estimates until the S-04 measurement; distances shown in routes may change by a few metres.
- jsdom does no real layout; visual problems are caught by the Playwright tests and by looking at screenshots.

## 5. Results on 26.12.2026 (final run for the Final Report)

Run on branch `feat/area-b-s10-kvkk` (PR #40) and `feat/area-b-android` (PR #24), both up to date with main.
"Live" = against Area A's real FastAPI code with `data/seed/d_block.json` (in-memory repository; routes,
NLP, route planner, schemas and CORS are the real code), started locally on port 8000.

| Test ID | What | How | Result |
|---|---|---|---|
| UT-UI-001 | Home screen, design tokens, EN/TR switch | Vitest | **Pass** (4) |
| UT-UI-002 | i18n keys in both languages | Vitest | **Pass** (2) |
| UT-UI-003 | Search screen with the mock API | Vitest | **Pass** (4) |
| UT-UI-004 | Route layer on the map | Vitest | **Pass** (7) |
| UT-UI-005 | Navigation reducer table | Vitest | **Pass** (70) |
| UT-DATA-001 | graph_check on the D-block graph (all 7 floors, 356 nodes, 367 edges; D032 -> D232 exists) | `tools/graph_check.py` | **Pass** |
| UT-DATA-002 | Room extraction from the PDFs | pytest | **Pass** (16) |
| UT-POS-004 | Map matching (snap to corridor) | Vitest | **Pass** (16 in the file, incl. QR payloads and entrance stickers) |
| E2E-NAV-001 | Search -> choose result -> its page | Vitest flow, mock **and live** | **Pass** (mock + live) |
| E2E-NAV-002 | Search -> route preview -> start -> arrived | Playwright + Vitest, mock **and live** `/route` | **Pass** (mock + live) |
| E2E-NAV-003 | Simulated walk reaches ARRIVED by itself | Vitest flow | **Pass** |
| E2E-POS-001 | QR sticker link / typed code sets the position | Playwright + Vitest | **Pass** |
| E2E-ADM-001 | Rename a room in the admin UI | Vitest flow (mock; live admin API not built, A-18) | **Pass** (mock) |
| E2E-OFF-001 | Offline during a route | Playwright + Vitest | **Pass** |
| E2E-NLP-001 | Typed TR and EN questions in the app ("d232 nerede", "bro gimme d232", "where is D207", "kafeterya nerede") | Vitest flow against the **live** `/query` | **Pass** (4/4) |
| ACC-UI-001 | axe on the main screens (EN and TR) + Lighthouse | Playwright + axe; Lighthouse 11.12 | **Pass** (axe 0 serious/critical; Lighthouse accessibility 100 on 9 pages) |
| FLD-APK-001 | Install the APK on an Android phone | manual | **Pass** (26.12, Samsung phone, CI APK): installs, map, room list, search, QR code all work |
| UAT-VOI-001 | Voice query + spoken step (run in the Android app) | manual | **Pass** (26.12): mic finds the room, steps are read aloud. Vibration at turns not checked yet (needs a walk in D block) |
| FLD-NAV-001, FLD-POS-003, UAT-USR-001 | Field tests and usability test | manual, team | **Not run** (team field day) |

Totals: Vitest 225 passed (24 files) + 6 live flow tests passed; Playwright 7 passed; pytest 16 passed;
Android branch (PR #24) Vitest 223 passed; frontend coverage **lines 81 %, branches 82 %, functions 73 %**
(target lines >= 70 %). CI (GitHub Actions "Frontend", "Android APK") green on both PRs.
