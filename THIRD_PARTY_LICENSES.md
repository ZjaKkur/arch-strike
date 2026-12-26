# Third-Party Licenses & Asset Provenance

Arch Strike 2.0 (Vertical Slice — `dev/2.0`) keeps all runtime code and 3D assets **100% offline** with zero external CDN dependencies.

## Libraries & Build Tooling

| Package | Version | License | Source / Notes |
| :--- | :--- | :--- | :--- |
| `three` | `^0.170.0` | MIT | https://github.com/mrdoob/three.js (bundled locally in `dist/`) |
| `vite` | `^6.0.0` | MIT | https://github.com/vitejs/vite (dev/build tool only) |

## First-Party 3D Assets (`public/assets/models/**/*.glb`)

All `.glb` models generated for the Vertical Slice are **first-party procedural assets authored by the Arch Strike project** via the reproducible generator [`scripts/build_vertical_slice_assets.mjs`](scripts/build_vertical_slice_assets.mjs) and distributed under the repository's **MIT License** (see [`LICENSE`](LICENSE)).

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
2. **First-Person Arms (`weapons/fp_arms.glb`):**
   - `SkinnedMesh` named `FP_Arms_Mesh` (`≤ 2,800 tris`, `≤ 500 KB`), canonical `-Z` bone chains (`upperarm_L -> forearm_L -> hand_L`, `upperarm_R -> forearm_R -> hand_R`).
3. **Modular Weapons (`weapons/m4a1.glb`, `weapons/p320.glb`):**
   - Oriented toward `-Z`, up `+Y`.
   - Material slots: `mat_receiver`, `mat_barrel`, `mat_stock`, `mat_mag`, `mat_darkmetal`.
   - Named sockets: `socket_optic`, `socket_muzzle`, `socket_underbarrel`, `socket_laser`, `socket_mag`, `socket_stock`, `socket_charm`, `grip_left`, `grip_right`, `eye_point`, `muzzle_point`, `eject_point`.
   - Animated child parts: `part_bolt` / `part_slide`, `part_barrel_assembly`, `part_iron_rear`, `part_iron_front`.
4. **Attachments (`weapons/attachments/*.glb`):** each `≤ 600 tris`, `≤ 180 KB`, preserving `eye_point`/`reticle_mesh` (optics), `muzzle_point` (muzzles), `grip_left` (grips), `flashlight_point`, `laser_origin`.
5. **Dust Arena Props (`props/dust_arena/*.glb`):** total `≤ 3.5 MB`, using trim material slots (`mat_sand`, `mat_sand_dark`, `mat_terracotta`, `mat_wood`, `mat_steel`, `mat_fabric`, `mat_crate`) so `mergeGeometries` keeps draw calls minimal.
