# Putting the backend on the internet (A-14)

The database runs on **Supabase** (PostgreSQL with PostGIS), the backend on **Render** (from `backend/Dockerfile`).
Both have free plans. Status: draft, written 26.12.2026 before the first real deploy; fix it when a step is different in reality.

## 1. Database on Supabase

1. New project. Region: the one closest to Turkey (e.g. Frankfurt). Write the database password down (password manager, never in Git).
2. *Connect* → choose the **Session pooler** connection string. Not "Direct connection" (IPv6 only, Render cannot reach it), not "Transaction pooler" (port 6543; it breaks the prepared statements that asyncpg uses).
3. Change the start of the string from `postgresql://` to `postgresql+asyncpg://`. That is our `DATABASE_URL`.

The tables are made by the backend itself when it starts (`alembic upgrade head`), including the PostGIS and pg_trgm extensions.

## 2. Backend on Render

1. *New* → *Web Service* → the GitHub repo `teduguide-project`, branch `main`.
2. Language **Docker**. Dockerfile path `backend/Dockerfile`, build context `.` (the repo root, because the image needs `data/seed`).
3. Plan **Free**. Health check path `/api/v1/health`.
4. Environment variables (never in Git):

| Name | Value |
|---|---|
| `DATABASE_URL` | the Supabase string from step 1 |
| `CORS_ORIGINS` | the address of the frontend, e.g. `https://<frontend>.vercel.app` (comma separated if more) |
| `JWT_SECRET` | a long random text, e.g. from `python -c "import secrets; print(secrets.token_urlsafe(48))"` |

Render builds the image and starts it. The log should end with `Uvicorn running on http://0.0.0.0:...`.

## 3. Put the D block in the database (once, and again when the map changes)

From your laptop, in `backend/` with the venv on:

```
DATABASE_URL='<the Supabase string>' python ../tools/build_seed.py
```

Then restart the service on Render (*Manual Deploy* → *Restart*), because the server keeps the walking map in memory.

## 4. Check

```
curl https://<service>.onrender.com/api/v1/health
curl "https://<service>.onrender.com/api/v1/locations/search?q=D232"
```

## Known limits of the free plans

- Render: the service sleeps after about 15 minutes without requests; the first request then takes 30-60 s. Before a demo, open `/health` a minute early (risk R-E).
- Supabase: a free project is paused after about a week without activity. Open it in the dashboard before the demo.
- Both companies change their free plans from time to time; check the numbers above on their sites.

## Try the image on your laptop

```
docker compose up -d db
docker build -f backend/Dockerfile -t teduguide-backend .
docker run --rm -p 8000:8000 \
  -e DATABASE_URL=postgresql+asyncpg://tedu:tedu@host.docker.internal:5432/tedu \
  teduguide-backend
```

Tested 26.12.2026 on an empty database: tables created on start, seed loaded, `/health`, search and `/query` answer; about 70 MB of memory.
