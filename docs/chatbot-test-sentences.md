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

## Set 2 (English only)

| # | Student types | Expected answer |
|---|---|---|
| 1 | yo wheres the toilet on floor 3 | **Restrooms on floor 3**: D3-10 (men) / D3-11 (women), with a route |
| 2 | where can i get coffee | **Cafeteria (D0-13), ground floor** |
| 3 | im late for class in d126 help!! | Route to **D126** (classroom, 1st floor), straight away |
| 4 | which floor is d230 | **D230 is on the 2nd floor** |
| 5 | is there a lift to db020 | **DB020 (amphi, floor −1)**: step-free route by **lift**, or a clear warning if there isn't one |
| 6 | wheres the libary | **Ayşe Ilıcak Library**, floors 3–4 (typo still understood), route to the 3rd-floor entrance |
| 7 | where can i study at night | **24/7 Workspace (D4-8), 4th floor** |
| 8 | info desk?? | **Infodesk (D3-13.2), 3rd floor**, at the library |
| 9 | hakan emekci office | **Hakan Emekci, office D206**, 2nd floor |
| 10 | studio d128 how do i get there | Route to **D128** (studio, 1st floor) |
| 11 | meeting room downstairs | **Meeting room DB022, floor −1** |
| 12 | terrace | **Terrace (D4-7), 4th floor** |
| 13 | d23 | Clarification: **"Which room do you mean? D230, D232…"** (incomplete code) |
| 14 | where is room 232 | **D232, 2nd floor** (missing "D" still works in D block) |
| 15 | can u book d232 for me | **"I can't book rooms, but I can show you the way to D232"** (out-of-scope action) |
