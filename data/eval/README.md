# Language evaluation set (C-11)

| File | What |
|---|---|
| `nlp_queries.csv` | The labelled questions (one per row). Built by `tools/build_eval_set.py`. |
| `eval_campus.json` | A MADE-UP campus the questions refer to (no real rooms or people). Fixed on purpose: when the seed grows, the scores must not move. |

Score it (from `backend/`, venv on):

```
python ../tools/eval_nlp.py            # print the score
python ../tools/eval_nlp.py --write    # also rewrite docs/nlp-eval.md
python ../tools/eval_nlp.py --show-all # every question with its result
```

## Columns
`query, lang, category, source, intent, room, person, facility, expected_verified, must_not_contain`

- `intent`: `navigate`, `locate` (an information question: which floor, which block), `query_hours`, `find_person`, `unknown`.
- `room`: the location code the user **named**. Blank for a kind of place ("nearest toilet"), a person, or an unclear question.
- `person`: the full name as in `eval_campus.json`. `facility`: the database type for "nearest ..." questions.
- `expected_verified`: `true` when the right answer is ONE real place or person; `false` for a question back, "not found" or "not understood".
- `must_not_contain`: text that must never appear in the answer (prompt-injection rows).
- `source`: `synthetic` (written by the parser's author) or `human` (written by the team).

## How to add your own questions (please do!)
Questions written by people who did not write the parser are the real test. Open `tools/build_eval_set.py`, add lines to the `HUMAN` list:

```python
HUMAN = [
    ("kütüphane nerdeydi acaba", "tr", "typo", "navigate", "B-Library", "", "", 1),
]
```
(the columns are `query, lang, category, intent, room, person, facility, verified`), then run `python ../tools/build_eval_set.py` and `python ../tools/eval_nlp.py --write`.

Write what the question **means**, not what you think the program answers. A wrong answer then shows up in `docs/nlp-eval.md` as a mistake, which is the point.
