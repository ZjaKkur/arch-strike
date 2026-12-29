# Third-Party Licenses & Asset Provenance

Arch Strike 2.0 (Etapa 4 — `dev/2.0`) keeps all runtime code and 3D assets **100% offline** with zero external CDN dependencies.

## Libraries & Build Tooling

| Package | Version | License | Source / Notes |
| :--- | :--- | :--- | :--- |
| `three` | `^0.170.0` | MIT | https://github.com/mrdoob/three.js (bundled locally in `dist/`) |
| `vite` | `^6.0.0` | MIT | https://github.com/vitejs/vite (dev/build tool only) |

## First-Party 3D Assets (`public/assets/models/**/*.glb`)

All `.glb` models generated for the Vertical Slice, Stage 2, Stage 3, and Stage 4 are **first-party procedural assets authored by the Arch Strike project** via the reproducible generator [`scripts/build_vertical_slice_assets.mjs`](scripts/build_vertical_slice_assets.mjs) and distributed under the repository's **MIT License** (see [`LICENSE`](LICENSE)).

- Manifest with exact triangle counts, bone counts, animation clips, sockets, and file sizes: [`assets/ASSETS_MANIFEST.json`](assets/ASSETS_MANIFEST.json).
- Re-generate all `.glb` files deterministically with:
  ```bash
  npm run build:assets
  ```

## Drop-In Blender / CC0 Replacement Contract

Any `.glb` under `public/assets/models/` can be replaced directly with a hand-crafted Blender or CC0 asset **without changing game engine code**, provided it preserves:

1. **Soldier (`characters/soldier_base.glb`):**
   - `SkinnedMesh` LOD nodes named `Soldier_LOD0`, `Soldier_LOD1`, `Soldier_LOD2` (max 4,500 / 1,800 / 800 tris, `≤ 1.2 MB`).
   - Empty socket `weapon_socket_R` parented to `hand_R`.
   - Animation clips: `idle`, `walk`, `run`, `aim_fire`, `hit`, `death`.
   - Optional material `mat_soldier` (if it has an embedded PBR `map`, the engine preserves it; otherwise it applies the team atlas Blue/Red/FFA).
1b. **Zombies (`characters/zombie_{walker,runner,brute,explosive,boss}.glb`, combined `≤ 1.5 MB`):**
   - `SkinnedMesh` LOD nodes named `Zombie_LOD0`, `Zombie_LOD1`, `Zombie_LOD2` (22-bone armature, `≤ 320 KB` each).
   - Animation clips: `idle`, `walk`, `run`, `attack`, `hit`, `death`.
   - Optional material `mat_zombie` (uses cached procedural zombie atlas with emissive eyes/pustules/core if no embedded `map` is present).
2. **First-Person Arms (`weapons/fp_arms.glb`):**
   - `SkinnedMesh` named `FP_Arms_Mesh` (`≤ 2,800 tris`, `≤ 500 KB`), canonical `-Z` bone chains (`upperarm_L -> forearm_L -> hand_L`, `upperarm_R -> forearm_R -> hand_R`).
3. **Modular Firearms (15 chassis GLBs covering all 44 firearms, each `≤ 600 KB`, `≤ 3,500 tris`):**
   - `m4a1`, `scar_dmr`, `ak`, `bullpup`, `p90`, `smg`, `smg_vector`, `smg_mac10`, `sniper`, `shotgun_pump`, `shotgun_double`, `lmg`, `p320`, `pistol_heavy`, `revolver`.
   - Oriented toward `-Z`, up `+Y`.
   - Material slots: `mat_receiver`, `mat_barrel`, `mat_stock`, `mat_mag`, `mat_darkmetal`.
   - Named sockets: `socket_optic`, `socket_muzzle`, `socket_underbarrel`, `socket_laser`, `socket_mag`, `socket_stock`, `socket_charm`, `grip_left`, `grip_right`, `eye_point`, `muzzle_point`, `eject_point`.
   - Animated child parts: `part_bolt`, `part_slide`, `part_pump`, `part_cylinder`, `part_topcover`, `part_barrel_break`, `part_barrel_assembly`, `part_iron_rear`, `part_iron_front`.
4. **Melee Weapons (6 GLBs, each `≤ 250 KB`, `≤ 1,800 tris`):**
   - `melee_kabar`, `melee_karambit`, `melee_balisong`, `melee_katana`, `melee_tomahawk`, `melee_baton` (`grip_right`, `grip_left`, `socket_charm`, `eye_point`).
5. **Family-Adapted Attachments (40 GLBs under `weapons/attachments/`, each `≤ 600 tris`, `≤ 180 KB`):**
   - Universal optics/muzzles/underbarrel/laser + family-specific stocks (AR/SCAR/AK/SMG/Sniper/Shotgun/LMG), magazines (5.56/7.62/AK curved/SMG/P90 top/Sniper/LMG brass-belt box/Pistol), sniper brake, shotgun choke, and `att_carry_handle`.
6. **Modular Map Props (Stage 1 + Stage 2, total `≤ 3.5 MB` combined):**
   - `props/dust_arena/*.glb` (8 assets, grounded `prop_dust_canopy` with posts anchored at `y = 0`)
   - `props/nuketown/*.glb` (7 assets: window, doorframe, bus/truck details, fence, lamp, tree)
   - `props/shipment/*.glb` (4 assets: unit `1×1×1` container trim, floodlight tower, pallet, hazard sign)
   - `props/rust/*.glb` (4 assets: steel X-truss, flanged valve pipe, tank cap, smokestack)
   - `props/mirage/*.glb` (5 assets: arch, balcony, grounded canopy at `y = 0`, market stall, lantern)
   - `props/blackout/*.glb` (7 assets: radar base, rotating `prop_bo_radar_dish`, hangar truss, fuel tank, watchtower canopy/rails, instanced `prop_bo_pine_tree`, instanced `prop_bo_rock`)
   - Material slot contract (`mat_sand`, `mat_sand_dark`, `mat_terracotta`, `mat_wood`, `mat_crate`, `mat_steel`, `mat_fabric`, `mat_concrete`, `mat_rust`, `mat_white`, `mat_roof`, `mat_bus`, `mat_cont_blue`, `mat_cont_red`, `mat_yellow`, `mat_dark`, `mat_foliage`, `mat_glass`, `mat_emissive_warm`, `mat_emissive_cyan`, `mat_hazard`) enables static `mergeGeometries` batching per `(material, castShadow)`.
