# tools (Area B data tools)

```bash
pip install -r tools/requirements.txt
# put the D-block PDF in uploads/ first (see docs/area-b-pdf-findings.md)
python tools/inspect_pdf.py   uploads/yer-yon-haritalari-d-blok.pdf            # B-01 summary of all pages
python tools/pdf_to_svg.py    uploads/yer-yon-haritalari-d-blok.pdf --block D --out data/floorplans   # B-03
python tools/extract_rooms.py uploads/yer-yon-haritalari-d-blok.pdf --block D --out data/floorplans   # B-04
pytest tools/tests -q                                                                                  # UT-DATA-002
python tools/build_web_data.py   # map pictures + rooms in metres -> frontend/src/data/campus.D.json (uses calibration.json)
python tools/refine_graph.py     # B-11 walking graph for floors -2..4 -> data/nav/D.json + frontend/src/data/nav.D.json
python tools/graph_check.py      # UT-DATA-001: every room reachable, test route D032 -> D232
```

## Scale (S-04)

`data/floorplans/D/calibration.json` holds the measured scale: 0.054 m per PDF point (54 m D0/D2 gallery,
measured on campus 02.12.2026; floor -1: 0.070 m/pt). The corridor lines in `refine_graph.py` were drawn
with the older estimate (`calibration.legacy-0.065.json`); `tools/frame.py` converts between the two, so
`refine_graph.py` can be re-run as it is. `draft_graph.py` is the first draft and is kept for reference.
