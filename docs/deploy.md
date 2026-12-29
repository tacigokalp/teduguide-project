# Putting the app on the internet (A-14)

| Part | Where | Address |
|---|---|---|
| Database (PostgreSQL + PostGIS) | Supabase, region eu-central-1 (Frankfurt) | private |
| Backend (FastAPI, `backend/Dockerfile`) | Render, region **Frankfurt** (must be next to the database) | https://teduguide-api.onrender.com |
| Frontend (React, `frontend/`) | Vercel | https://teduguide-app.vercel.app |
| Keep-alive and uptime record | UptimeRobot, every 5 minutes | `/api/v1/health` |

All four are free plans. First deployed on 26.12.2026 by following the steps below.
Passwords, the database address and `JWT_SECRET` live only in the dashboards and a password manager, never in Git.

## 1. Database on Supabase

1. New project. Region: Frankfurt (eu-central-1). Save the database password in a password manager.
2. *Connect* → *Direct* → Connection Method **Session pooler**, Type **URI**. Not "Direct connection" (IPv6 only, Render cannot reach it), not "Transaction pooler" (port 6543; it breaks the prepared statements that asyncpg uses).
3. In the string, put the password in place of `[YOUR-DATABASE-PASSWORD]` (without the brackets) and change the start from `postgresql://` to `postgresql+asyncpg://`. That is our `DATABASE_URL`. If the password has characters like `@ # / ? %`, choose a new one with only letters and digits.

The tables (and the PostGIS and pg_trgm extensions) are made by the backend itself when it starts (`alembic upgrade head`).

## 2. Backend on Render

1. *New* → *Web Service* → repo `teduguide-project`, branch `main`. Name `teduguide-api` (the name gives the address).
2. Language **Docker**. Region **Frankfurt**, next to the database. The form starts on Oregon: change it, a service cannot move later. Our first service stayed in Oregon by mistake and every search took about 1 s instead of 0.08 s ([perf/README.md](perf/README.md)). Root Directory **empty** (the image needs `data/seed`). Dockerfile Path `./backend/Dockerfile`.
3. Instance type **Free** (the form may start on a paid one). Health Check Path `/api/v1/health`.
4. Environment variables:

| Name | Value |
|---|---|
| `DATABASE_URL` | the Supabase string from step 1 |
| `JWT_SECRET` | a long random text: `python3 -c "import secrets; print(secrets.token_urlsafe(48))"` |
| `CORS_ORIGINS` | `https://teduguide-app.vercel.app,http://localhost:5173,https://localhost` (no `/` at the end) |

The three addresses are: the website, `npm run dev` on a laptop, and the Android app (Capacitor serves the app from `https://localhost`; without it the APK cannot reach the backend).

The log should end with `Uvicorn running on http://0.0.0.0:10000`. `GET / 404` lines in the log are normal: there is no page at `/`.
Every push to `main` builds and deploys again by itself.

## 3. Put the D block in the database

Once, and again whenever the map data changes. From your laptop, in `backend/` with the venv on:

```
read -r DATABASE_URL        # paste the Supabase string, then press Enter
export DATABASE_URL
python ../tools/build_seed.py
clear                       # the string with the password was on the screen
```

`read` waits for you to paste: press Enter only after pasting. The output lists the row counts (28.12.2026: 7 floors, 358 nav_nodes, 370 nav_edges, 125 locations, 7 people). It takes about a minute over the internet.
**Careful (A-18):** this writes the names, offices and other details from the file over what an admin changed in the app. Copy such changes into the data file first.
If the map data changed later, restart the service on Render afterwards (*Manual Deploy* → *Restart service*), because the server keeps the walking map in memory.

## 4. Frontend on Vercel

1. *Add New* → *Project* → import `teduguide-project`. This is a new project; the course website (`tedu-guide`) is a different one.
2. Vercel offers a "multi-service project" because the repo has several apps. Do not use it: choose Root Directory **`frontend`**; the preset becomes **Vite**.
3. Environment variables, each with Type **Config** (not Secret) and Environments **Production and Preview**:

| Name | Value | Why |
|---|---|---|
| `VITE_API_URL` | `https://teduguide-api.onrender.com/api/v1` | where the backend is |
| `VITE_USE_MOCK` | `1` | hybrid mode: what the backend does not have yet comes from the test data |
| `VITE_LIVE_ENDPOINTS` | `health,search,query,route,nav-graph` | these go to the real backend; add a name when the backend gets that endpoint |

Why Config: `VITE_*` values are built into the site, so every visitor can read them anyway. Vercel refuses to save them as Secret; a Secret one cannot be edited into Config, so remove it and add it again.
None of them is secret: no password ever goes into a `VITE_*` variable.

`frontend/vercel.json` sends every path to `index.html`, so reloading `/search` or `/map` does not give a 404.
After changing a value, redeploy: *Deployments* → *...* → *Redeploy*, with "Use existing Build Cache" **off**. Changing a value needs the second login step (authenticator code) if it is turned on.
Check that the new value is in the site: open the site, then in Render → *Logs* → *Live tail* the endpoint you added must appear (e.g. `GET /api/v1/buildings/D/nav-graph 200`).

## 5. Keep it awake: UptimeRobot

Render's free service sleeps after about 15 minutes without outside requests; the first request then takes 30-60 s. Render's own health checks do not count.
UptimeRobot → *New monitor* → type **HTTP(s)**, URL `https://teduguide-api.onrender.com/api/v1/health`, interval **5 minutes**. It also e-mails when the server is down, and its uptime page is our evidence for NFR-03 (test MON-AVL-001).

## 6. Check (test E2E-DEP-001)

```
curl https://teduguide-api.onrender.com/api/v1/health
curl "https://teduguide-api.onrender.com/api/v1/locations/search?q=D232"
```

Then open the site, search "D232" and watch Render → *Logs* → *Live tail*: a line `"POST /api/v1/query HTTP/1.1" 200 OK` must appear (the typed text is never in the log, A-19).
Note: the Diagnostics screen of the app shows the test data in hybrid mode, because its requests do not carry the live header. Use the log instead.

Result on 26.12.2026: passed. From Turkey, one search or `/query` takes about 70-80 ms (a few ms on a laptop); D032 → D232 gave 111.7 m (88.7 m since the hall path was added on 28.12). With 100 users at once: [perf/README.md](perf/README.md).

## Known limits of the free plans

- Render: about 750 free hours a month, enough for one service that never sleeps (UptimeRobot keeps it awake). 0.1 CPU and 512 MB; the backend uses about 70 MB.
- Supabase: a free project is paused after about a week without activity; the 5-minute checks reach the database only through real searches, so open the dashboard before the demo.
- The companies change their free plans from time to time; check the numbers on their sites.

## Try the backend image on your laptop

```
docker compose up -d db
docker build -f backend/Dockerfile -t teduguide-backend .
docker run --rm -p 8000:8000 \
  -e DATABASE_URL=postgresql+asyncpg://tedu:tedu@host.docker.internal:5432/tedu \
  teduguide-backend
```
