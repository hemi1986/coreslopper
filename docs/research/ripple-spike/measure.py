# Throwaway measurement of the Ripple spike (ST-240). Run with:
#   uv run --with numpy python docs/research/ripple-spike/measure.py <source.mp4> <original-frame.png> <edited-frame.png> <ripple.mp4> <marker-frame>
# Prints one JSON line: frame counts, sizes, the change per frame inside the edited region, PSNR outside it, and how
# closely the sound follows the source's.
import json
import subprocess
import sys

import numpy as np


def frames(path, width, height):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-vf", f"scale={width}:{height}:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
        check=True, capture_output=True,
    ).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, height, width, 3).astype(np.float32)


def image(path, width, height):
    return frames(path, width, height)[0]


def size(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", path],
        check=True, capture_output=True, text=True,
    ).stdout.strip().split(",")
    return int(out[0]), int(out[1])


def sound(path):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32)


def psnr(a, b, mask):
    keep = ~mask
    mse = ((a - b) ** 2)[keep].mean()
    return float(10 * np.log10(255 ** 2 / max(mse, 1e-9)))


source, original, edited, ripple, marker = sys.argv[1:6]
marker = int(marker)
width, height = size(ripple)
# Work at a common small size: the source and the Ripple clip differ in size.
w, h = 480, round(480 * height / width / 2) * 2
src = frames(source, w, h)
out = frames(ripple, w, h)
orig = image(original, w, h)
edit = image(edited, w, h)

# The edited region: where the edit differs from its original frame, grown by a few pixels.
diff = np.abs(edit - orig).mean(axis=2)
mask = diff > 25
for _ in range(6):
    grown = mask.copy()
    grown[1:] |= mask[:-1]
    grown[:-1] |= mask[1:]
    grown[:, 1:] |= mask[:, :-1]
    grown[:, :-1] |= mask[:, 1:]
    mask = grown
region = np.broadcast_to(mask[..., None], (h, w, 3))

n = min(len(src), len(out))
result = {
    "ripple": ripple.split("/")[-1],
    "size": [width, height],
    "frames": {"source": len(src), "ripple": len(out)},
    "regionShare": round(float(mask.mean()), 4),
}
# How far each checked frame moved toward the edit inside the region: 0 = still the source, 1 = like the edited frame
# (only exact for the marker frame; elsewhere the object moves, so read it with the eye check).
checks = {}
for name, index in (("first", 0), ("marker", marker), ("middle", n // 2), ("last", n - 1)):
    inside_src = src[index][region]
    inside_out = out[index][region]
    inside_edit = edit[region]
    toward = np.abs(inside_out - inside_src).mean() / max(np.abs(inside_edit - orig[region]).mean(), 1e-6)
    checks[name] = {
        "frame": index,
        "changeInRegion": round(float(toward), 2),
        "psnrOutside": round(psnr(out[index], src[index], region), 2),
    }
result["checks"] = checks
result["psnrOutsideMean"] = round(float(np.mean([psnr(out[i], src[i], region) for i in range(n)])), 2)

a, b = sound(source), sound(ripple)
if len(a) and len(b):
    m = min(len(a), len(b))
    corr = float(np.corrcoef(a[:m], b[:m])[0, 1])
    result["sound"] = {"seconds": [round(len(a) / 16000, 3), round(len(b) / 16000, 3)], "correlation": round(corr, 4)}
else:
    result["sound"] = {"source": bool(len(a)), "ripple": bool(len(b))}
print(json.dumps(result))
