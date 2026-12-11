# WiFi fingerprints

CSV columns (one row = one access point heard in one scan):

`point_label,floor,x,y,ts,device,bssid,ssid,rssi,freq`

- **Real survey files** (backlog S-05, collector app C-05, see `collector/README.md`) are copied here after
  `python ../tools/check_survey.py raw.csv --out ../data/fingerprints/survey_<floor>.csv`.
- **`SYNTHETIC_*.csv`** is fake data from `tools/make_synthetic_fingerprints.py` (backlog C-03).
  It only exists to build and test the pipeline. It is not committed (see `.gitignore`);
  make it with `python ../tools/make_synthetic_fingerprints.py` from the `backend` folder.
  **Never report accuracy, error or any other number measured on it as real.**
- Only access-point identifiers and signal strengths are recorded: no personal data.
