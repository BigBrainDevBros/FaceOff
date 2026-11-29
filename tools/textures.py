#!/usr/bin/env python3
"""Bakes downloaded PBR materials into the small textures the game ships.

    python3 tools/textures.py <raw dir> [--out src/zombie/tex] [--size 512]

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
    "roof": ("RoofingTiles013A", True, 80),
}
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
            g = g.point(lambda v: max(0, min(255, int(round(((v / 255.0 - m) * 1.15 + m) * k * 255)))))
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


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("raw"); ap.add_argument("--out", default="src/zombie/tex"); ap.add_argument("--size", type=int, default=512)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    bake(a.raw, a.out, a.size)
