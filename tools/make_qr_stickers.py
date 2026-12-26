"""B-13: printable QR stickers for fixed points of the D block (entrances, lifts, stairs).

Each sticker holds a link like https://teduguide-app.vercel.app/?at=D-0-S-ENTRANCE.
Opened with the phone camera it starts the app at that point; scanned inside the app it sets
the position. The app resolves these points itself (services/positioning localQrPosition), so
no server is needed. Run:  python tools/make_qr_stickers.py   ->  docs/qr-stickers-D.pdf
"""
import json
from pathlib import Path

from reportlab.graphics import renderPDF
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[1]


def fonts() -> tuple[str, str]:
    """A font with Turkish letters (ş, ı, ğ); the built-in Helvetica has none."""
    for folder in ("/usr/share/fonts/truetype/dejavu", "C:/Windows/Fonts"):
        for regular, bold in (("DejaVuSans.ttf", "DejaVuSans-Bold.ttf"), ("arial.ttf", "arialbd.ttf")):
            if (Path(folder) / regular).exists() and (Path(folder) / bold).exists():
                pdfmetrics.registerFont(TTFont("TG", str(Path(folder) / regular)))
                pdfmetrics.registerFont(TTFont("TG-Bold", str(Path(folder) / bold)))
                return "TG", "TG-Bold"
    raise SystemExit("No font with Turkish letters found (DejaVu Sans or Arial).")


REG, BOLD = "Helvetica", "Helvetica-Bold"
SITE = "https://teduguide-app.vercel.app"
FLOOR_TR = {-2: "-2. kat", -1: "-1. kat (bodrum)", 0: "Zemin kat", 1: "1. kat", 2: "2. kat", 3: "3. kat", 4: "4. kat"}
FLOOR_EN = {-2: "Floor -2", -1: "Floor -1 (basement)", 0: "Ground floor", 1: "Floor 1", 2: "Floor 2", 3: "Floor 3", 4: "Floor 4"}
WHAT = {  # refCode suffix -> (Turkish, English)
    "S-ENTRANCE": ("Ana giriş (güney)", "Main entrance (south)"),
    "N-ENTRANCE": ("Kuzey giriş", "North entrance"),
    "W-ENTRANCE": ("Batı giriş", "West entrance"),
    "LIFT": ("Asansör önü", "In front of the lift"),
    "M-STAIR": ("Orta merdiven", "Middle stairs"),
}
WANTED = [(0, "S-ENTRANCE"), (0, "N-ENTRANCE"), (0, "W-ENTRANCE"), (0, "LIFT"), (-1, "LIFT"), (0, "M-STAIR"), (-1, "M-STAIR")]


def sticker(c: canvas.Canvas, x: float, y: float, w: float, h: float, floor: int, what: str) -> None:
    at = f"D-{floor}-{what}"
    c.setStrokeColorRGB(0.8, 0.8, 0.8)
    c.setDash(3, 3)
    c.rect(x, y, w, h)  # cut line
    c.setDash()
    c.setFillColorRGB(0.06, 0.37, 0.58)
    c.setFont(BOLD, 16)
    c.drawCentredString(x + w / 2, y + h - 13 * mm, "TEDU Guide")
    c.setFont(BOLD, 12)
    c.drawCentredString(x + w / 2, y + h - 19 * mm, "Buradasınız · You are here")
    size = 62 * mm
    qr = QrCodeWidget(f"{SITE}/?at={at}", barLevel="M")
    b = qr.getBounds()
    d = Drawing(size, size, transform=[size / (b[2] - b[0]), 0, 0, size / (b[3] - b[1]), 0, 0])
    d.add(qr)
    renderPDF.draw(d, c, x + (w - size) / 2, y + 30 * mm)
    tr, en = WHAT[what]
    c.setFillColorRGB(0, 0, 0)
    c.setFont(BOLD, 11.5)
    c.drawCentredString(x + w / 2, y + 22 * mm, f"D blok · {FLOOR_TR[floor]} · {tr}")
    c.setFont(REG, 9.5)
    c.drawCentredString(x + w / 2, y + 16 * mm, f"D block · {FLOOR_EN[floor]} · {en}")
    c.setFont(REG, 8)
    c.setFillColorRGB(0.35, 0.35, 0.35)
    c.drawCentredString(x + w / 2, y + 10.5 * mm, "Telefon kamerasıyla ya da uygulamada okutun")
    c.drawCentredString(x + w / 2, y + 7 * mm, "Scan with your phone camera or in the app")
    c.drawCentredString(x + w / 2, y + 3.5 * mm, at)


def main() -> None:
    global REG, BOLD
    REG, BOLD = fonts()
    nodes = json.loads((ROOT / "frontend/src/data/nav.D.json").read_text(encoding="utf-8"))["nodes"]
    known = {n.get("refCode") for n in nodes}
    for floor, what in WANTED:  # every sticker must point at a real node on the walking map
        assert f"D-{floor}-{what}" in known, f"D-{floor}-{what} is not on the walking map"
    out = ROOT / "docs/qr-stickers-D.pdf"
    c = canvas.Canvas(str(out), pagesize=A4)
    c.setTitle("TEDU Guide QR stickers, D block")
    W, H = A4
    w, h = W / 2, H / 2
    for i, (floor, what) in enumerate(WANTED):
        if i and i % 4 == 0:
            c.showPage()
        k = i % 4
        sticker(c, (k % 2) * w, H - (k // 2 + 1) * h, w, h, floor, what)
    c.save()
    print(out)


if __name__ == "__main__":
    main()
