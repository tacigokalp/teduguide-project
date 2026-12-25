# WiFi positioning data (C-10)

- `d_block_points.json`: where each survey label (`DB1-C1`, `D0-C1`, `D1-C1`, ...) is, in metres
  on the floor plans of `data/floorplans/D`.
- `d_block_cells.json`: the walkable 1 m cells the GP map answers from.
- `out/` (ignored by git): `radio_map_gp.json` (used by the app), `radio_map.json` (k-NN,
  for comparison), `metrics.json`, `parity.json`, built from the survey CSVs. The CSVs are
  not in the repository.

Rebuild everything with one command:

    python tools/train_positioning.py <survey folder>/*.csv --since 2026-12-22 \
        --report docs/positioning-eval.md

It takes a few minutes. Needs numpy (`pip install -e "backend[dev]"`).

Differences from the design (Project.md §13 C10): the k-NN is written with numpy instead of
scikit-learn, so no `model.joblib` is made; the rules in `backend/app/positioning/knn.py` are
the reference for the TypeScript estimator (C-12).

Two methods are measured the same way (`docs/positioning-eval.md`): the Gaussian-process map
of `backend/app/positioning/gp.py`, which the app uses (copied on the phone as
`LocalGpEstimator.ts`), and the planned k-NN of `knn.py` as the baseline.
