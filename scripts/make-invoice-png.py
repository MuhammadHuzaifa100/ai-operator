# Draw samples/extract/inv-03.png: a simple invoice image used by the extraction test set.
from PIL import Image, ImageDraw, ImageFont

W, H = 1240, 1600
img = Image.new("RGB", (W, H), (255, 255, 255))
d = ImageDraw.Draw(img)


def f(size, bold=False):
    name = "C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf"
    try:
        return ImageFont.truetype(name, size)
    except Exception:
        return ImageFont.load_default()


x, y = 90, 80
d.text((x, y), "SINDH HARDWARE SUPPLIES", font=f(46, True), fill=(15, 15, 20))
y += 70
d.text((x, y), "INVOICE", font=f(34, True), fill=(15, 15, 20))
y += 64
for line in [
    "Invoice No: SHS-5520",
    "Issue date: 2025-09-27",
    "Due date: 2025-10-27",
    "Currency: USD",
    "Bill to: Northwind Logistics, 12 Mall Road, Lahore",
]:
    d.text((x, y), line, font=f(28), fill=(20, 20, 25))
    y += 46
y += 20
d.line((x, y, W - 90, y), fill=(120, 120, 130), width=2)
y += 24
d.text((x, y), "ITEMS", font=f(30, True), fill=(15, 15, 20))
y += 52
items = [
    "Steel shelving unit (SH-90) | qty 8 | unit 145.00 | amount 1160.00",
    "Pallet jack, manual | qty 2 | unit 310.00 | amount 620.00",
    "Safety gloves, pair | qty 50 | unit 6.40 | amount 320.00",
]
for line in items:
    d.text((x, y), line, font=f(26), fill=(20, 20, 25))
    y += 46
y += 24
d.line((x, y, W - 90, y), fill=(120, 120, 130), width=2)
y += 26
for line, bold in [
    ("Subtotal: 2100.00", False),
    ("Tax (0%): 0.00", False),
    ("Total: 2100.00", True),
]:
    d.text((x, y), line, font=f(30, bold), fill=(15, 15, 20))
    y += 50
y += 20
d.text((x, y), "Payment terms: Net 15", font=f(26), fill=(60, 60, 70))

img.save("samples/extract/inv-03.png")
print("wrote samples/extract/inv-03.png", img.size)
