# Lighthouse accessibility results (ACC-UI-001)

Date: 10.11.2026 · Lighthouse 12.8.2 · headless Chrome 157 · mobile · accessibility category only
Build: `npm run build:mock`, served with `npx vite preview --outDir dist-mock --port 4173`
Node 22.23.4 · `npm test`: 156 passed before the run

| Page | Score | Failing audits | Issues fixed |
|---|---|---|---|
| `/` (home) | 100 | none | none needed |
| `/search?q=D232` | 100 | none | none needed |
| `/map/D/2` | 100 | none | none needed |
| `/settings` | 100 | none | none needed |
| `/consent` | 100 | none | none needed |

Target: 90 or more on every page → **met**. No code changes.

## How it was run
- `/consent` was run in a fresh profile (no consent given yet).
- The other four pages need consent first, otherwise the app redirects to `/consent`. A headless
  Chrome was started with its own profile and `--remote-debugging-port=9333`; `localStorage`
  `tg.settings = {"consent":"granted","stepFree":false,"voice":false,"haptics":true}` was set in
  that profile with a small Playwright script. Lighthouse then ran with
  `--port=9333 --disable-storage-reset`, so the setting was kept. Each report's final URL was
  checked to be the requested page, not `/consent`.
- Command per page:
  `npx lighthouse@12 <url> --only-categories=accessibility --form-factor=mobile --port=9333 --disable-storage-reset`

Still to do by hand for ACC-UI-001: 5 minutes with TalkBack on an Android phone.
