# A-14: the backend in one box, for Render (or any Docker host).
#
# Build from the REPO ROOT (the seed data lives in data/, next to backend/):
#   docker build -f backend/Dockerfile -t teduguide-backend .
# Run it on your laptop against the local database (docker compose up -d db):
#   docker run --rm -p 8000:8000 \
#     -e DATABASE_URL=postgresql+asyncpg://tedu:tedu@host.docker.internal:5432/tedu \
#     teduguide-backend
# Settings come from environment variables (see .env.example). The .env file is never copied in.

FROM python:3.11-slim

# No .pyc files, and print logs immediately (Render shows them live).
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Same folder shape as the repo, because the code finds data/ as "three folders up".
WORKDIR /srv/backend

# 1. Libraries first. This layer is rebuilt only when pyproject.toml changes, so a code
#    change builds in seconds. Only the runtime list, never the dev tools (pytest, ruff...).
COPY backend/pyproject.toml ./
RUN python -c "import tomllib; d = tomllib.load(open('pyproject.toml', 'rb')); \
print('\n'.join(d['project']['dependencies']))" > /tmp/requirements.txt \
 && pip install -r /tmp/requirements.txt

# 2. Our code and the data the seed script reads.
COPY backend/alembic.ini ./
COPY backend/alembic ./alembic
COPY backend/app ./app
COPY data/seed /srv/data/seed
COPY tools/build_seed.py /srv/tools/build_seed.py

# Do not run as root: if somebody broke in through the app, they could not change the box.
RUN useradd --create-home --uid 10001 app
USER app

# Render tells the app which port to use in $PORT; on a laptop it is 8000.
ENV PORT=8000
EXPOSE 8000

# On every start: bring the tables up to date (does nothing if they already are), then serve.
# One process only: the walking map is kept in memory, and the free plan has 512 MB.
# --proxy-headers: Render sits in front of us and does HTTPS.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port \"$PORT\" --proxy-headers --forwarded-allow-ips='*'"]
