# Privacy (KVKK) checklist (C-15)

Checked on 2026-12-25 against `main` at `131d446`, by reading the code (and, for the
server log, by running the server). Item 1 was checked again at `2307bce`, after A-19 was
merged. This is a student team's check, not legal advice.

**Result: not ready to sign as it is.** The log problem is fixed, but the privacy text still
describes things that do not exist and leaves one out.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | No position, WiFi values or typed text in server logs | PASS (fixed by A-19, PR #34) | The access log drops everything after `?` (`backend/app/core/logs.py`, tested in `backend/tests/test_privacy_logs.py`). Seen when running the server: a search is logged as `"GET /api/v1/locations/search HTTP/1.1"`. Position and WiFi values travel in POST bodies, which are not logged. |
| 2 | No database table stores users' positions | PASS | `backend/app/db/models.py`: campus, navigation, admin and survey tables only. The `fingerprint_*` tables are for survey data, not for users. |
| 3 | Question text is not sent to another company | PASS | No external AI provider. The optional model (C-07) runs on a machine of the team (`OLLAMA_URL`). Checked 26.12. |
| 4 | Questions are not cached | PASS | `backend/app/nlp/llm.py` keeps nothing after the answer. Checked 26.12. |
| 5 | "Manual position only" turns off WiFi scanning and the camera | PASS | WiFi is started only when consent is `granted` (`state/NavigationProvider.tsx`); the QR camera is offered only then (`features/position/PositionScreen.tsx`). |
| 6 | The last route stays in the browser; `/admin` is never cached | PASS | IndexedDB (`services/offline.ts`); `/api/v1/admin` is `NetworkOnly` (`vite.config.ts`). |
| 7 | Voice: the text says where the audio goes | PASS | Consent screen and `services/speech.ts`: in Chrome the audio goes to Google. |
| 8 | Survey files contain no personal data, and stay out of the repository | PASS | Columns: point, floor, x, y, time, phone model, BSSID, SSID, signal, frequency. No name or account; the SSID column is empty in the files used. CSV files and the radio map are not committed. |
| 9 | The consent text and privacy notice match the code | **FAIL** | See below. |
| 10 | A data-retention statement exists | PARTLY | Table in `docs/privacy-notice.md`; contact address and hosting providers are still `[TODO]`. |
| 11 | Transfer abroad (KVKK Art. 9) answered with the advisor | OPEN | Question for the team. |
| 12 | Turkish text proofread | OPEN | To be done by a reviewer. |

## Where the text and the code differ (item 9)

1. ~~"Only the text is sent to OpenAI"~~: fixed, the texts now say the question stays on our server (C-07).
2. ~~"Our server keeps a short-lived copy"~~: fixed, the texts no longer say so and there is no cache.
3. Not mentioned: the last 4 searches are kept in the browser (`tg.recent`, `lib/recent.ts`), and
   search answers are cached there by the service worker.
4. "WiFi signal list ... goes to our server": this matches `main` (`POST /position`, which the
   backend does not offer yet). The design, and the estimator of C-12, compute the position **on
   the phone**. When C-13 is wired in, the text must say that the WiFi list never leaves the phone.

## To do before signing

- [x] Stop logging the search text (A-19, merged).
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
