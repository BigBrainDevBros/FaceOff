#!/usr/bin/env python3
"""Bakes downloaded PBR materials into the small textures the game ships.

    python3 tools/textures.py <raw dir> [--sky <hdri dir>] [--out src/zombie/tex] [--size 512]

<raw dir> holds one folder per material as unzipped from ambientCG (1K-JPG):
<Name>/<Name>_1K-JPG_Color.jpg, _NormalGL.jpg, _Roughness.jpg. The raw files are
not in the repository (60 MB); only the baked ones are, see docs/textures.md.

Per material three files are written:
  <id>_c.jpg  colour. For "tint" materials it is reduced to grey detail with a fixed
              mean, so that the vertex colour of the map decides the hue and the
              texture only adds the surface. Others keep their own colours.
  <id>_n.jpg  normal map (OpenGL convention), same size.
  <id>_r.jpg  half size; green = roughness, blue = 255 (metalness comes from the
              material factor), red = ambient occlusion when the source has it.
"""
import argparse, json, os, sys
from PIL import Image, ImageOps, ImageStat

# id -> (source folder, tint?, jpeg quality of the colour map)
MATERIALS = {
    "metal": ("Metal027", True, 80),
    "plate": ("DiamondPlate008C", True, 80),
    "planks": ("Planks040", True, 80),
    "fabric": ("Fabric086", True, 78),
    "concrete": ("Concrete049", True, 78),
    "road": ("Road012A", True, 78),
    "plaster": ("PaintedPlaster010", False, 80),
    "wall": ("PaintedPlaster010", True, 78),
    "roof": ("RoofingTiles013A", True, 80),
}
CONTRAST = {"wall": 0.4}  # detail contrast of a tint texture (default 1.15); walls are large and want it quiet
MEAN = 0.70  # mean brightness of a tint texture (the game multiplies by 1 / MEAN)


def bake(raw, out, size):
    info = {}
    for mid, (name, tint, q) in MATERIALS.items():
        base = os.path.join(raw, name, name + "_1K-JPG_")
        col = Image.open(base + "Color.jpg").convert("RGB").resize((size, size), Image.LANCZOS)
        if tint:
            g = ImageOps.grayscale(col)
            m = ImageStat.Stat(g).mean[0] / 255.0
            k = MEAN / max(m, 1e-3)
            con = CONTRAST.get(mid, 1.15)
            g = g.point(lambda v: max(0, min(255, int(round(((v / 255.0 - m) * con + m) * k * 255)))))
            col = Image.merge("RGB", (g, g, g))
        col.save(os.path.join(out, mid + "_c.jpg"), quality=q, optimize=True, subsampling=2 if tint else 1)
        nrm = Image.open(base + "NormalGL.jpg").convert("RGB").resize((size, size), Image.LANCZOS)
        nrm.save(os.path.join(out, mid + "_n.jpg"), quality=80, optimize=True, subsampling=1)
        half = size // 2
        rough = ImageOps.grayscale(Image.open(base + "Roughness.jpg")).resize((half, half), Image.LANCZOS)
        ao_path = base + "AmbientOcclusion.jpg"
        ao = ImageOps.grayscale(Image.open(ao_path)).resize((half, half), Image.LANCZOS) if os.path.exists(ao_path) else Image.new("L", (half, half), 255)
        Image.merge("RGB", (ao, rough, Image.new("L", (half, half), 255))).save(os.path.join(out, mid + "_r.jpg"), quality=78, optimize=True, subsampling=0)
        sizes = [os.path.getsize(os.path.join(out, mid + s)) for s in ("_c.jpg", "_n.jpg", "_r.jpg")]
        info[mid] = {"source": name, "tint": tint, "bytes": sum(sizes)}
        print("%-9s %-20s %6d + %6d + %6d = %7d bytes" % (mid, name, sizes[0], sizes[1], sizes[2], sum(sizes)))
    with open(os.path.join(out, "index.json"), "w") as f:
        json.dump({"size": size, "mean": MEAN, "materials": info}, f, indent=1, sort_keys=True)
        f.write("\n")
    print("total %d bytes" % sum(v["bytes"] for v in info.values()))


SKY_RANGE = 24.0  # brightest value kept in the environment image (the sun disc is far brighter and is clipped)


def bake_sky(folder, out):
    """ambientCG sky HDRI -> sky_c.jpg (what the player sees) and sky_e.png (light for reflections).

    sky_e.png is 256 x 256 RGB: the top half is colour / M with gamma 2, the bottom half is M
    as grey, where M = max(r, g, b) / SKY_RANGE. Two plain images instead of an alpha channel,
    because a browser canvas premultiplies alpha and would destroy the colours.
    """
    import glob
    import numpy as np
    import OpenEXR  # pip install OpenEXR
    exr = glob.glob(os.path.join(folder, "*_HDR.exr"))[0]
    jpg = glob.glob(os.path.join(folder, "*_TONEMAPPED.jpg"))[0]
    Image.open(jpg).convert("RGB").resize((1024, 512), Image.LANCZOS).save(os.path.join(out, "sky_c.jpg"), quality=82, optimize=True, subsampling=1)
    with OpenEXR.File(exr) as f:
        ch = f.channels()
        key = "RGBA" if "RGBA" in ch else "RGB"
        full = (ch[key].pixels if key in ch else np.stack([ch[c].pixels for c in "RGB"], axis=2)).astype("float32")[:, :, :3]
    fy, fx = full.shape[0] // 128, full.shape[1] // 256      # box filter down to 256 x 128
    hdr = full[:128 * fy, :256 * fx].reshape(128, fy, 256, fx, 3).mean(axis=(1, 3))
    hdr = np.clip(hdr, 0, SKY_RANGE)
    m = np.clip(hdr.max(axis=2) / SKY_RANGE, 1.0 / 255, 1)
    m8 = np.ceil(np.sqrt(m) * 255).clip(1, 255)          # M with gamma 2, rounded up so colour / M stays <= 1
    mq = (m8 / 255.0) ** 2
    col = np.sqrt(np.clip(hdr / (mq[:, :, None] * SKY_RANGE), 0, 1))
    top = (col * 255 + 0.5).astype("uint8")
    bot = np.repeat(m8.astype("uint8")[:, :, None], 3, axis=2)
    Image.fromarray(np.concatenate([top, bot], axis=0), "RGB").save(os.path.join(out, "sky_e.png"), optimize=True)
    name = os.path.basename(exr).replace("_1K_HDR.exr", "")
    sizes = [os.path.getsize(os.path.join(out, f)) for f in ("sky_c.jpg", "sky_e.png")]
    print("sky       %-20s %6d + %6d bytes, mean %.2f, peak kept %.0f" % (name, sizes[0], sizes[1], float(hdr.mean()), SKY_RANGE))
    return {"source": name, "range": SKY_RANGE, "bytes": sum(sizes)}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("raw"); ap.add_argument("--out", default="src/zombie/tex"); ap.add_argument("--size", type=int, default=512)
    ap.add_argument("--sky", help="folder of an unzipped ambientCG sky HDRI (1K, with *_HDR.exr and *_TONEMAPPED.jpg)")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    bake(a.raw, a.out, a.size)
    if a.sky:
        idx_path = os.path.join(a.out, "index.json")
        idx = json.load(open(idx_path)); idx["sky"] = bake_sky(a.sky, a.out)
        with open(idx_path, "w") as f:
            json.dump(idx, f, indent=1, sort_keys=True); f.write("\n")
