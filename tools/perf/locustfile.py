"""A-22 / PT-LOAD-001: many people use the app at the same time.

Each simulated user does what a student does: searches a room, asks where something is
(a question the fast path answers) and asks for a route. Between two actions they wait 1-3 s,
like a person reading the screen.

Install once (not part of the backend):  pip install -r tools/perf/requirements.txt
Run (100 users, 10 more every second, 2 minutes), from the repo root:
    locust -f tools/perf/locustfile.py --host https://teduguide-api.onrender.com \
        --headless -u 100 -r 10 -t 2m --csv docs/perf/live
The results are in docs/perf/live_stats.csv (one row per request type, times in ms).
Only run it against OUR server: it sends thousands of requests.
"""

import random

from locust import HttpUser, between, events, task

# Real rooms of the D block; the route pairs are made from these.
ROOMS = ["D032", "D232", "D207", "D013", "D0-13", "DB014", "DB018", "D101", "D224", "D-1-3"]
QUESTIONS = ["D232 nerede?", "where is D207", "d013", "en yakın tuvalet nerede", "kafeterya nerede"]
SEARCHES = ["D232", "D207", "lab", "kafeterya", "tuvalet", "D0-13", "amfi", "D013"]

ids: dict[str, int] = {}


@events.test_start.add_listener
def find_room_ids(environment, **_kwargs) -> None:
    """Look the database ids up once, before the users start (the route needs ids)."""
    import requests  # comes with locust

    for code in ROOMS:
        r = requests.get(f"{environment.host}/api/v1/locations/search", params={"q": code}, timeout=60)
        hit = next((x for x in r.json() if x["code"] == code), None)
        if hit:
            ids[code] = hit["locationId"]
    if len(ids) < 2:
        raise RuntimeError(f"Could not find the rooms on {environment.host}; is the D block seeded?")


class Student(HttpUser):
    wait_time = between(1, 3)

    @task(3)
    def search(self) -> None:
        self.client.get(
            "/api/v1/locations/search",
            params={"q": random.choice(SEARCHES)},
            name="GET /locations/search",
        )

    @task(2)
    def question(self) -> None:
        self.client.post(
            "/api/v1/query", json={"text": random.choice(QUESTIONS)}, name="POST /query"
        )

    @task(2)
    def route(self) -> None:
        start, goal = random.sample(sorted(ids), 2)
        self.client.post(
            "/api/v1/route",
            json={"from": {"locationId": ids[start]}, "to": {"locationId": ids[goal]}},
            name="POST /route",
        )
