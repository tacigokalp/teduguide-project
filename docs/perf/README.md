# Speed test with 100 users (A-22, PT-LOAD-001)

**Date:** 26.12.2026. **Tool:** Locust 2.48 ([tools/perf/locustfile.py](../../tools/perf/locustfile.py)).
**Load:** 100 simulated users, 10 more every second, 2 minutes. Each user waits 1-3 s between actions and does
search : question (fast path / rules) : route = 3 : 2 : 2.
**Where the users were:** one laptop in Turkey, so every time includes the internet trip to the server.

Targets (Test Plan): p95 < 2 s (NFR-01), 100 users at the same time without errors (NFR-02).
p50 = half of the requests were faster than this; p95 = 95 % were faster.

## Result: live server (Render Free, Frankfurt, database on Supabase Frankfurt)

| Request | Count | Errors | p50 | p95 | p99 | Max |
|---|---|---|---|---|---|---|
| GET /locations/search | 1857 | 0 | 600 ms | 1700 ms | 2200 ms | 3065 ms |
| POST /query | 1308 | 0 | 380 ms | 930 ms | 1300 ms | 1450 ms |
| POST /route | 1206 | 0 | 570 ms | 1500 ms | 2200 ms | 3139 ms |
| **All** | **4371** | **0** | **500 ms** | **1500 ms** | **2100 ms** | **3139 ms** |

36.5 requests per second. **p95 1.5 s: meets the 2 s target, no errors.** 1 % of the requests (p99) took more than 2 s.
With one user a request takes about 70-80 ms (measured the same day), so most of the time above is waiting:
the free plan has 0.1 CPU, and 100 users ask for more than that.
Files: `live_stats.csv`, `live_stats_history.csv` (second by second).

## For comparison: the same test on a laptop

| Request | Count | Errors | p50 | p95 |
|---|---|---|---|---|
| GET /locations/search | 2456 | 0 | 9 ms | 13 ms |
| POST /query | 1680 | 0 | 4 ms | 7 ms |
| POST /route | 1671 | 0 | 8 ms | 13 ms |
| **All** | **5807** | **0** | **8 ms** | **12 ms** |

48.4 requests per second (all that the users asked for). The code itself is fast; the live numbers are set by
the free server and the network. Files: `local_*.csv`.

## What we learned: the region matters

The first live service was by mistake in Oregon (USA), with the database in Frankfurt. Every database question
crossed the Atlantic twice, and a search makes 3-4 of them:

| Same test, 100 users | Oregon | Frankfurt |
|---|---|---|
| All requests, p95 | 2200 ms (target missed) | **1500 ms** |
| Requests per second | 26.0 | 36.5 |
| One search alone | ~980 ms | ~80 ms |

The service was rebuilt in Frankfurt the same day (see [deploy.md](../deploy.md)). The Oregon files are kept in
`oregon/` (also a 25-user run).

## Limits of this test

- One laptop made all the load; real users would come from many places.
- 2 minutes only; no test over hours.
- The free Render plan can change; a paid plan (0.5 CPU) would be faster.
- Database writes (admin) were not tested: the admin part does not exist yet (A-17, A-18).

## Run it again

```
pip install -r tools/perf/requirements.txt
locust -f tools/perf/locustfile.py --host https://teduguide-api.onrender.com \
    --headless -u 100 -r 10 -t 2m --csv docs/perf/live
```
Only against our own server.
