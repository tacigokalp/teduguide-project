# Chatbot test sentences (Area B → Area C)

Messy sentences a student might type, with the answer we expect. Rooms are the real D-block rooms
(from the official PDFs, `frontend/src/data/campus.D.json`).

| # | Student types | Expected answer |
|---|---|---|
| 1 | bro gimme d232 | Route to **D232** (classroom, 2nd floor) |
| 2 | nearest toilet pls | Route to the **nearest restroom on the user's floor** (e.g. floor 2: D2-10 men / D2-11 women); no position → ask which floor |
| 3 | How can i go to d232 | Route to **D232**, 2nd floor |
| 4 | d 232 nerde | **D232 is on the 2nd floor** (space inside the code still matches) |
| 5 | where is capins office | **Prof. Dr. Tolga Kurtuluş Çapın, D207**, 2nd floor, with a route |
| 6 | kafeterya nerde ya | **Cafeteria (D0-13), ground floor**, next to the lobby |
| 7 | library open till when?? | Opening hours of **Ayşe Ilıcak Library** (floors 3–4), or "no hours info" — never a made-up time |
| 8 | mescit nerede | **Prayer rooms, floor −2**; ask "women's or men's?" (D-2-8 / D-2-9) |
| 9 | amfi d026 | **D026, ground floor** (the amphi closest to the lobby) |
| 10 | db016 wheelchair route | Route to **DB016 (amphi, floor −1) by lift**, or a warning if no step-free route exists |
| 11 | en yakın çay ocağı | Route to the **nearest kitchenette** on the user's floor (e.g. D2-9) |
| 12 | 24 saat açık çalışma yeri var mı | **24/7 Workspace (D4-8), 4th floor** |
| 13 | d2322 | Clarification: **"Did you mean D232?"** — no silent guess |
| 14 | hocam d999 nerde | **"I couldn't find D999"** + hint to check the code — never an invented room |
| 15 | whats the weather like | Polite **"I can only help with finding places on campus"** (unknown intent) |
