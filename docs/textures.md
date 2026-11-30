# Textures

The "photo textures" look of the generated maps uses eight PBR materials from ambientCG (https://ambientcg.com). All ambientCG assets are published under the Creative Commons CC0 1.0 Universal licence: they may be used and redistributed, commercially too, without credit. The credit below is given anyway.

## Sources

| Id in the game | ambientCG asset | Used for |
| --- | --- | --- |
| `metal` | Metal027 | car shells, racks, frames; also the painted wall panels (`paint`) |
| `plate` | DiamondPlate008C | car floors and decks |
| `planks` | Planks040 | crates, counters, tables, sleepers |
| `fabric` | Fabric086 | seats |
| `concrete` | Concrete049 | platform, track bed, camp floors |
| `road` | Road012A | ground beside the track |
| `plaster` | PaintedPlaster010 | station kiosk, camp walls |
| `roof` | RoofingTiles013A | station canopy |
| `wall` | PaintedPlaster010 (grey, low contrast) | walls of the 1v1 maps |

The sky is the ambientCG HDRI EveningSkyHDRI046B: its tone-mapped picture is the visible sky of the train map (`sky_c.jpg`) and its light, clipped and packed into `sky_e.png`, drives the reflections.

Created using the assets above from ambientCG.com, licensed under the Creative Commons CC0 1.0 Universal License.

## Baking

The downloads (1K JPG, about 60 MB) are not in the repository. `tools/textures.py <raw dir> --sky <hdri dir>` (the sky step needs `pip install OpenEXR`) turns them into the files in `src/zombie/tex/` (about 1 MB in all): a 512 px colour map, a 512 px normal map and a 256 px map with roughness in green. Most colour maps are reduced to grey detail with a fixed mean, so the colours of a map are still chosen in its code and the texture only adds the surface. The files travel in the lazy zombie pack, so the first load of the 1v1 game does not grow.

## Use

`src/zombie/client/tex.js` loads them. The map generator (`Z.mapGen.glb` in `src/zombie/client/trainview.js`) gives every box world-scaled UVs and embeds the textures in the generated GLB; run-time scenery asks `Z.tex.material()`. The look is the player setting "Picture" in the menu dock (`src/meta/gfx.js`); "Flat colours" turns it off.
