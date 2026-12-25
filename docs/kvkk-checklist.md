# Privacy (KVKK) checklist (C-15)

Checked on 2026-12-25 against `main` at `131d446`, by reading the code (and, for the
server log, by running the server). This is a student team's check, not legal advice.

**Result: not ready to sign as it is.** One item fails in the code, and the privacy text
describes things that do not exist yet.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | No position, WiFi values or typed text in server logs | **FAIL** (typed text) | `GET /api/v1/locations/search?q=...` puts the text in the web address, and uvicorn's access log prints the full address. In hybrid mode the app can send the whole sentence there (`api/client.ts`). Seen when running the server: `"GET /api/v1/locations/search?q=ahmet+hocanin+odasi+nerede HTTP/1.1"`. Position and WiFi values travel in POST bodies, which are not logged. There is no log filter and no log test (Project.md A12). |
| 2 | No database table stores users' positions | PASS | `backend/app/db/models.py`: campus, navigation, admin and survey tables only. The `fingerprint_*` tables are for survey data, not for users. |
| 3 | Only the question text goes to OpenAI | NOT BUILT | No code calls OpenAI (C-07). The consent screen already says the text is sent there. |
| 4 | Parsed questions are cached for at most 1 hour | NOT BUILT | No cache exists. The privacy notice says the server keeps one. |
| 5 | "Manual position only" turns off WiFi scanning and the camera | PASS | WiFi is started only when consent is `granted` (`state/NavigationProvider.tsx`); the QR camera is offered only then (`features/position/PositionScreen.tsx`). |
| 6 | The last route stays in the browser; `/admin` is never cached | PASS | IndexedDB (`services/offline.ts`); `/api/v1/admin` is `NetworkOnly` (`vite.config.ts`). |
| 7 | Voice: the text says where the audio goes | PASS | Consent screen and `services/speech.ts`: in Chrome the audio goes to Google. |
| 8 | Survey files contain no personal data, and stay out of the repository | PASS | Columns: point, floor, x, y, time, phone model, BSSID, SSID, signal, frequency. No name or account; the SSID column is empty in the files used. CSV files and the radio map are not committed. |
| 9 | The consent text and privacy notice match the code | **FAIL** | See below. |
| 10 | A data-retention statement exists | PARTLY | Table in `docs/privacy-notice.md`; contact address and hosting providers are still `[TODO]`. |
| 11 | Transfer abroad (KVKK Art. 9) answered with the advisor | OPEN | Question for the team. |
| 12 | Turkish text proofread | OPEN | To be done by a reviewer. |

## Where the text and the code differ (item 9)

1. "Only the text is sent to OpenAI": today nothing is sent (C-07 is not built).
2. "Our server keeps a short-lived copy of how a question was understood": there is no cache.
3. Not mentioned: the last 4 searches are kept in the browser (`tg.recent`, `lib/recent.ts`), and
   search answers are cached there by the service worker.
4. "WiFi signal list ... goes to our server": this matches `main` (`POST /position`, which the
   backend does not offer yet). The design, and the estimator of C-12, compute the position **on
   the phone**. When C-13 is wired in, the text must say that the WiFi list never leaves the phone.

## To do before signing

- [ ] Stop logging the search text (Area A): drop the query string from the access log, and add
      the log test of A12.
- [ ] Correct points 1-3 above in `docs/privacy-notice.md` and the consent screen (Area B / C).
- [ ] Point 4 together with C-13.
- [ ] Fill in the `[TODO]` items; ask the advisor about KVKK Art. 9.

## For later: the Android app (PR #24, not merged)

Its manifest has `android:allowBackup="true"`, so data the app keeps on the phone can be part of
the phone's cloud backup. Set it to `false`, or say so in the notice.

## Signatures

Two team members, after the items above are done.

Reviewer 1: ______________________  Date: __________

Reviewer 2: ______________________  Date: __________
