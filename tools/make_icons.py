"""Rasterise the app icon to PNG without any image library (stdlib only).

Draws: dark rounded square, a gradient progress ring (violet → volt) and a bold "10".
    python tools/make_icons.py
"""
import math
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "icons"
BG = (10, 12, 19)
TRACK = (28, 34, 52)
C1 = (139, 107, 255)
C2 = (200, 245, 60)
TXT = (238, 240, 248)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def shape(x, y, maskable):
    """Colour at unit coords (0..1) or None for transparent."""
    s = 512
    X, Y = x * s, y * s
    if not maskable:
        r = 116
        cx = min(max(X, r), s - r)
        cy = min(max(Y, r), s - r)
        if (X - cx) ** 2 + (Y - cy) ** 2 > r * r:
            return None
    scale = 0.78 if maskable else 1.0
    X = (X - 256) / scale + 256
    Y = (Y - 256) / scale + 256
    col = BG
    d = math.hypot(X - 256, Y - 256)
    if abs(d - 168) <= 20:
        ang = (math.degrees(math.atan2(Y - 256, X - 256)) + 90) % 360
        col = lerp(C1, C2, ang / 324) if ang <= 324 else TRACK
    # "1": a vertical bar with a small flag
    if 168 <= X <= 214 and 196 <= Y <= 316:
        col = TXT
    if 146 <= X <= 214 and 196 <= Y <= 226 and (X - 146) >= (226 - Y) * 0.9:
        col = TXT
    # "0": an elliptical ring
    ex, ey = (X - 296) / 52, (Y - 256) / 62
    ix, iy = (X - 296) / 24, (Y - 256) / 34
    if ex * ex + ey * ey <= 1 and ix * ix + iy * iy > 1:
        col = TXT
    return col


def render(size, maskable=False):
    rows = []
    ss = 3
    for j in range(size):
        row = bytearray([0])
        for i in range(size):
            acc = [0, 0, 0]
            a = 0
            for sj in range(ss):
                for si in range(ss):
                    c = shape((i + (si + .5) / ss) / size, (j + (sj + .5) / ss) / size, maskable)
                    if c:
                        a += 1
                        for k in range(3):
                            acc[k] += c[k]
            if a:
                row += bytes([acc[0] // a, acc[1] // a, acc[2] // a, 255 * a // (ss * ss)])
            else:
                row += bytes([0, 0, 0, 0])
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    (OUT / "icon-192.png").write_bytes(render(192))
    (OUT / "icon-512.png").write_bytes(render(512))
    (OUT / "icon-maskable-512.png").write_bytes(render(512, maskable=True))
    print("icons written to", OUT)
