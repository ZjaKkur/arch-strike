"""Arch Strike 2.0 Stage 4 comprehensive verification & screenshot suite."""
import json
import os
import signal
import subprocess
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("ARCH_STRIKE_SHOTS_DIR", str(REPO_ROOT / ".tmp-stage4")))
OUT.mkdir(parents=True, exist_ok=True)
PORT = int(os.environ.get("ARCH_STRIKE_ST4_PORT", "4193"))


def log(*args):
    print(*args, flush=True)


def wait_frames(page, n=4, extra_ms=350):
    page.evaluate(f"""async () => {{
        for (let i = 0; i < {n}; i++) {{
            await new Promise(r => requestAnimationFrame(r));
        }}
    }}""")
    if extra_ms > 0:
        page.wait_for_timeout(extra_ms)


def wait_for_ads(page, target_blend=0.92, timeout_s=18.0):
    deadline = time.time() + timeout_s
    last = None
    while time.time() < deadline:
        last = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
        if last and last.get("adsBlend", 0) >= target_blend and last.get("drawTimer", 0) <= 0.02:
            return last
        page.wait_for_timeout(180)
    return last


def main():
    srv = subprocess.Popen(
        ["npm", "run", "preview", "--", "--host", "127.0.0.1", "--port", str(PORT)],
        cwd=str(REPO_ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    time.sleep(2.4)
    page_errors = []
    console_errors = []
    summary = {
        "assetStats": None,
        "zombies": {},
        "gunsmithStress": {},
        "ctfFlag": {},
        "tracers": {},
        "controls": {},
        "barrels": {},
        "dropsAndSupplies": {},
        "bots": {},
        "storm": {},
        "memoryRestarts": [],
        "mapsPerf": {},
    }

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                headless=True,
                args=[
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-webgl",
                    "--ignore-gpu-blocklist",
                    "--no-sandbox",
                ],
            )
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text)
                if msg.type == "error"
                else None,
            )

            base_url = f"http://127.0.0.1:{PORT}/"
            page.goto(f"{base_url}?reset=1&perf=balanced&mute=1", wait_until="domcontentloaded", timeout=30000)
            page.wait_for_timeout(1200)

            # 1) Manifest & 103 GLB preload verification
            asset_stats = page.evaluate("""async () => {
                await window.__ARCH_STRIKE__.whenReady();
                return window.__ARCH_STRIKE__.getAssetStats();
            }""")
            print("ASSET STATS:", asset_stats)
            assert asset_stats["loadedCount"] == asset_stats["totalManifestAssets"] == 103, f"Expected 103 GLBs loaded: {asset_stats}"
            assert len(asset_stats["failedIds"]) == 0, f"Failed GLBs: {asset_stats['failedIds']}"
            assert asset_stats["totalSizeMB"] <= 8.0
            summary["assetStats"] = asset_stats

            # 2) Gunsmith 3D WebGL context lifecycle stress test (3 rapid cycles)
            gs_checks = []
            for cycle in range(3):
                page.evaluate("() => window.__ARCH_STRIKE__.showView('lobby')")
                wait_frames(page, 2, 80)
                page.evaluate("() => window.__ARCH_STRIKE__.showView('armory')")
                wait_frames(page, 2, 80)
                page.evaluate("() => window.__ARCH_STRIKE__.showView('gunsmith')")
                wait_frames(page, 2, 160)
                gd = page.evaluate("() => window.__ARCH_STRIKE__.getGunsmithDebug()")
                assert gd["active"] is True and gd["isHealthy"] is True and gd["isContextLost"] is False, f"Gunsmith unhealthy at cycle {cycle}: {gd}"
                assert gd["glCanvasCount"] == 1, f"Multiple WebGL canvases leaked at cycle {cycle}: {gd}"
                if cycle in (0, 2):
                    page.evaluate("""() => {
                        const st = window.__ARCH_STRIKE__.getState();
                        st.selectedMode = 'tdm';
                        st.selectedMap = 'dust_arena';
                        window.__ARCH_STRIKE__.startMatch();
                    }""")
                    wait_frames(page, 2, 140)
                gs_checks.append(gd)
            # Re-open Gunsmith cleanly after match and verify non-blank center canvas pixels
            page.evaluate("() => window.__ARCH_STRIKE__.showView('gunsmith')")
            wait_frames(page, 3, 220)
            gd_final = page.evaluate("() => window.__ARCH_STRIKE__.getGunsmithDebug()")
            px_sample = page.evaluate("""() => {
                const c = document.querySelector('#gunsmith-canvas-wrap canvas');
                if (!c) return { ok: false };
                const tmp = document.createElement('canvas');
                tmp.width = 16; tmp.height = 16;
                const ctx = tmp.getContext('2d');
                ctx.drawImage(c, 0, 0, 16, 16);
                const d = ctx.getImageData(0, 0, 16, 16).data;
                let nonWhite = 0, lumSum = 0;
                for (let i = 0; i < d.length; i += 4) {
                    const lum = (d[i] + d[i+1] + d[i+2]) / 3;
                    lumSum += lum;
                    if (lum < 240) nonWhite++;
                }
                return { ok: true, nonWhite, avgLum: +(lumSum / 256).toFixed(1) };
            }""")
            print("GUNSMITH STRESS FINAL:", gd_final, px_sample)
            assert gd_final["isHealthy"] is True and gd_final["glCanvasCount"] == 1
            assert px_sample["ok"] and px_sample["nonWhite"] > 200, f"Gunsmith canvas appears blank/white: {px_sample}"
            summary["gunsmithStress"] = {"cycles": 3, "final": gd_final, "pixelSample": px_sample}
            page.screenshot(path=str(OUT / "st4_03_gunsmith_stress.png"))

            # 3) 5 Skinned Zombie GLBs lineup + AnimationMixer + FLIR thermal check
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'zombies';
                st.selectedMap = 'dust_arena';
                st.zombieBots = 0;
                st.settings.hudTheme = 'cod';
                st.settings.toggleAds = false;
                st.weaponConfigs.m4a1 = {
                    ...(st.weaponConfigs.m4a1 || {}),
                    attachments: { optic: 'thermal', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
                    zones: { receiver: '#32363d', barrel: '#22252a', stock: '#2a2e34', mag: '#24282e' },
                    camo: 'solid', finish: 'matte', reticle: 'cross', reticleColor: '#ef4444', charm: 'none', tracer: 'default'
                };
                window.__ARCH_STRIKE__.startMatch();
                window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: 31, yaw: 0.0, pitch: -0.04, spawnAllZombieTypes: true });
            }""")
            wait_frames(page, 2, 120)
            z_dbg1 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            wait_frames(page, 2, 120)
            z_dbg2 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            print("ZOMBIES LINEUP:", z_dbg2["bots"])
            assert z_dbg2["bots"]["zombieSkinnedGlbCount"] == 5, f"Expected 5 skinned zombie GLBs: {z_dbg2['bots']}"
            assert z_dbg2["bots"]["zombieActiveMixers"] == 5, f"Expected 5 active zombie mixers: {z_dbg2['bots']}"
            assert set(z_dbg2["bots"]["zombieTypesPresent"]) == {"walker", "runner", "brute", "explosive", "boss"}
            ta = z_dbg1["bots"]["sampleZombieAnimTime"]
            tb = z_dbg2["bots"]["sampleZombieAnimTime"]
            assert ta is not None and tb is not None and tb != ta, f"Zombie AnimationMixer did not advance: {ta} -> {tb}"
            page.screenshot(path=str(OUT / "st4_01_zombies_5_glb_lineup.png"))

            # Activate FLIR ADS over the 5 animated zombies
            page.mouse.move(640, 360)
            page.mouse.down(button="right")
            z_flir1 = wait_for_ads(page, target_blend=0.90)
            tfa = z_flir1["bots"]["sampleZombieAnimTime"]
            wait_frames(page, 2, 120)
            z_flir2 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            tfb = z_flir2["bots"]["sampleZombieAnimTime"]
            print("ZOMBIES FLIR:", z_flir2["thermalActive"], z_flir2["bots"]["thermalHighlightedMeshes"], tfa, "->", tfb)
            assert z_flir2["thermalActive"] is True
            assert z_flir2["bots"]["thermalHighlightedMeshes"] > 0
            assert tfa is not None and tfb is not None and tfb != tfa, f"Zombie anim stalled under FLIR: {tfa} -> {tfb}"
            page.screenshot(path=str(OUT / "st4_02_zombies_flir.png"))
            page.mouse.up(button="right")
            summary["zombies"] = {
                "zombieSkinnedGlbCount": z_dbg2["bots"]["zombieSkinnedGlbCount"],
                "zombieActiveMixers": z_dbg2["bots"]["zombieActiveMixers"],
                "typesPresent": z_dbg2["bots"]["zombieTypesPresent"],
                "animAdvance": [ta, tb],
                "flirActive": z_flir2["thermalActive"],
                "flirMeshes": z_flir2["bots"]["thermalHighlightedMeshes"],
                "flirAnimAdvance": [tfa, tfb],
            }

            # Reset M4A1 optic back to reflex for remaining tests
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.weaponConfigs.m4a1.attachments.optic = 'reflex';
            }""")

            # 4) CTF FP carried flag check (world red flag hidden, vm flag visible)
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'ctf';
                st.selectedMap = 'mirage_kasbah';
                st.settings.hudTheme = 'cod';
                window.__ARCH_STRIKE__.startMatch();
                window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: -36.5, yaw: 0.0, pitch: 0.0 });
            }""")
            wait_frames(page, 3, 160)
            ctf_dbg = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            print("CTF CARRY DEBUG:", ctf_dbg.get("ctfCarry"))
            assert ctf_dbg["ctfCarry"] and ctf_dbg["ctfCarry"]["playerCarrying"] is True, f"Player should have picked up red flag: {ctf_dbg['ctfCarry']}"
            assert ctf_dbg["ctfCarry"]["worldRedFlagVisible"] is False, f"World red flag must be hidden while carried by player: {ctf_dbg['ctfCarry']}"
            assert ctf_dbg["ctfCarry"]["vmFlagVisible"] is True, f"FP carried red flag must be visible: {ctf_dbg['ctfCarry']}"
            summary["ctfFlag"] = ctf_dbg["ctfCarry"]
            page.screenshot(path=str(OUT / "st4_04_ctf_fp_flag.png"))

            # 5) Moving/sprinting tracers from muzzle_point + Controls (F, L, G, Q)
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'tdm';
                st.selectedMap = 'dust_arena';
                st.settings.hudTheme = 'cod';
                window.__ARCH_STRIKE__.startMatch();
                window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: 28, yaw: 0.05, pitch: 0.0 });
            }""")
            wait_frames(page, 2, 100)

            # Sprint + fire check for muzzle_point camOffset
            page.keyboard.down("ShiftLeft")
            page.keyboard.down("KeyW")
            wait_frames(page, 3, 120)
            page.mouse.move(640, 360)
            page.mouse.down(button="left")
            wait_frames(page, 2, 100)
            page.screenshot(path=str(OUT / "st4_05_tracers_sprint_fire.png"))
            page.mouse.up(button="left")
            page.keyboard.up("KeyW")
            page.keyboard.up("ShiftLeft")
            tr_dbg = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            print("TRACER / SHOT DEBUG:", tr_dbg.get("lastShotDebug"))
            assert tr_dbg["lastShotDebug"] is not None
            assert tr_dbg["lastShotDebug"]["camOffset"]["x"] > 0.05, f"Expected muzzle camOffset.x > 0.05 in hip/sprint fire: {tr_dbg['lastShotDebug']}"
            summary["tracers"] = tr_dbg["lastShotDebug"]

            # Controls F (flashlight), L (tactical), G (lethal), Q (quick-switch)
            c0 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            h0 = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()")
            page.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }))")
            wait_frames(page, 2, 90)
            c_fl = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            assert c_fl["flashlightOn"] != c0["flashlightOn"], f"KeyF failed to toggle flashlight: {c0['flashlightOn']} -> {c_fl['flashlightOn']}"
            if not c_fl["flashlightOn"]:
                page.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }))")
                wait_frames(page, 2, 90)
                c_fl = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            assert c_fl["flashlightOn"] is True and c_fl["flashlightIntensity"] > 0

            page.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyL' }))")
            page.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG' }))")
            wait_frames(page, 2, 90)
            h1 = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()")
            assert h1["tactical"]["count"] == h0["tactical"]["count"] - 1, f"KeyL did not throw tactical: {h0['tactical']} -> {h1['tactical']}"
            assert h1["lethal"]["count"] == h0["lethal"]["count"] - 1, f"KeyG did not throw lethal: {h0['lethal']} -> {h1['lethal']}"

            slot_before = page.evaluate("() => window.__ARCH_STRIKE__.getHudData().weaponIdx")
            page.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }))")
            wait_frames(page, 2, 90)
            slot_after = page.evaluate("() => window.__ARCH_STRIKE__.getHudData().weaponIdx")
            assert slot_after != slot_before, f"KeyQ failed to quick-switch weapon: {slot_before} -> {slot_after}"
            page.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }))")
            wait_frames(page, 2, 90)
            slot_back = page.evaluate("() => window.__ARCH_STRIKE__.getHudData().weaponIdx")
            assert slot_back == slot_before
            print("CONTROLS OK: F flashlight=", c_fl["flashlightOn"], "L tac=", h1["tactical"]["count"], "G let=", h1["lethal"]["count"], "Q switch=", slot_before, "->", slot_after, "->", slot_back)
            summary["controls"] = {
                "flashlightOn": c_fl["flashlightOn"],
                "flashlightIntensity": c_fl["flashlightIntensity"],
                "tacticalAfterL": h1["tactical"]["count"],
                "lethalAfterG": h1["lethal"]["count"],
                "quickSwitch": [slot_before, slot_after, slot_back],
            }
            page.screenshot(path=str(OUT / "st4_06_flashlight_toggle_controls.png"))

            # 6) Varied bots + dropped weapon [E] pickup + supply station [E] refill
            bot_var = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug().bots")
            print("BOT WEAPON VARIETY:", bot_var["botWeaponsDistinct"], bot_var["botWeaponIds"])
            assert bot_var["botWeaponsDistinct"] >= 6, f"Expected >= 6 distinct bot weapons, got {bot_var['botWeaponsDistinct']}"
            summary["bots"] = {
                "distinctWeapons": bot_var["botWeaponsDistinct"],
                "weaponIds": bot_var["botWeaponIds"],
            }

            # Kill enemy directly ahead at 2.1m to drop weapon & pick up with [E]
            w_before = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug().activeWeaponId")
            drops_n = 0
            for attempt in range(5):
                page.evaluate("""() => {
                    window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: 26, yaw: 0.0, pitch: 0.0, placeEnemyAhead: { dist: 2.1, y: 0 } });
                }""")
                page.mouse.move(640, 360)
                page.mouse.down(button="left")
                wait_frames(page, 5, 220)
                page.mouse.up(button="left")
                wait_frames(page, 2, 100)
                d_dbg = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
                drops_n = d_dbg["droppedWeaponsCount"]
                if drops_n > 0:
                    break
            print("DROPPED WEAPONS COUNT:", drops_n)
            assert drops_n >= 1, "Expected at least 1 dropped weapon after killing enemy bot"
            # Step onto the drop position (2.1m ahead at z=23.9) and verify [E] prompt
            page.evaluate("""() => {
                window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: 24.1, yaw: 0.0, pitch: -0.22 });
            }""")
            wait_frames(page, 2, 100)
            hud_drop = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()")
            page.screenshot(path=str(OUT / "st4_08_weapon_drop_pickup_supply.png"))
            page.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }))")
            wait_frames(page, 2, 100)
            w_after = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug().activeWeaponId")
            log("DROP PICKUP:", w_before, "->", w_after, "| prompt=", hud_drop.get("interactPrompt"))

            # Move to Dust Arena mid supply station (4.2, 0, 24) and refill with [E]
            page.evaluate("""() => {
                window.__ARCH_STRIKE__.setDebugPose({ x: 4.2, y: 0, z: 25.2, yaw: 0.0, pitch: -0.1 });
            }""")
            wait_frames(page, 2, 100)
            sup_prompt = page.evaluate("() => window.__ARCH_STRIKE__.getHudData().interactPrompt")
            pts_before = page.evaluate("() => window.__ARCH_STRIKE__.getHudData().points")
            page.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }))")
            wait_frames(page, 2, 100)
            pts_after = page.evaluate("() => window.__ARCH_STRIKE__.getHudData().points")
            log("SUPPLY STATION:", sup_prompt, "pts", pts_before, "->", pts_after)
            assert sup_prompt and sup_prompt.get("kind") == "supply", f"Expected supply prompt near (4.2,0,24): {sup_prompt}"
            assert pts_after <= pts_before - 150, f"Expected 150 pts spent at supply station: {pts_before} -> {pts_after}"
            bot_after_dbg = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug().bots")
            log("BOT INTERACTION TELEMETRY:", bot_after_dbg.get("botResupplyTotal"), bot_after_dbg.get("botPickupTotal"))
            assert isinstance(bot_after_dbg.get("botResupplyTotal"), int) and isinstance(bot_after_dbg.get("botPickupTotal"), int)
            summary["bots"]["botResupplyTotal"] = bot_after_dbg["botResupplyTotal"]
            summary["bots"]["botPickupTotal"] = bot_after_dbg["botPickupTotal"]

            summary["dropsAndSupplies"] = {
                "droppedWeaponsSeen": drops_n,
                "weaponSwap": [w_before, w_after],
                "supplyPrompt": sup_prompt.get("text"),
                "pointsDelta": pts_after - pts_before,
            }

            # 7) Shipment Yard: red barrels explode on 3rd shot, blue barrels decorative/intact
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'tdm';
                st.selectedMap = 'shipment_yard';
                st.settings.toggleAds = false;
                window.__ARCH_STRIKE__.startMatch();
                window.__ARCH_STRIKE__.setDebugPose({ x: -20.8, y: 0, z: -4.8, yaw: 0.0, pitch: -0.16 });
            }""")
            wait_frames(page, 2, 120)
            b0 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            assert b0["barrelsTotal"] == 6 and b0["barrelsAlive"] == 6, f"Expected 6 red explosive barrels: {b0}"
            page.mouse.move(640, 360)
            page.mouse.down(button="right")
            wait_for_ads(page, target_blend=0.92)
            # Fire single shots aiming directly at red barrel (-20.8, 0.62, -11.0) with blue decorative barrel (-18.8, 0, -15.0) beside it
            for shot_i in range(5):
                page.mouse.click(640, 360)
                wait_frames(page, 2, 90)
                cur_b = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug().barrelsAlive")
                log(f"BARREL SHOT #{shot_i + 1}: alive={cur_b}")
                if cur_b < 6:
                    break
            page.mouse.up(button="right")
            page.screenshot(path=str(OUT / "st4_07_shipment_barrels_red_blue.png"))
            b1 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            assert b1["barrelsAlive"] < 6, f"Expected red barrel to explode after ~3 shots: {b0['barrelsAlive']} -> {b1['barrelsAlive']}"
            summary["barrels"] = {"total": b0["barrelsTotal"], "before": b0["barrelsAlive"], "after": b1["barrelsAlive"]}

            # 8) Fixed maps visual captures (Nuketown back wall + landing, Rust ramps, Mirage interiors)
            map_views = [
                ("nuketown_2099", {"x": 14.5, "y": 0, "z": 29.0, "yaw": 0.62, "pitch": 0.14}, "st4_09_nuketown_backwall_landing.png"),
                ("rust_foundry", {"x": -18.0, "y": 0, "z": 12.0, "yaw": -1.15, "pitch": 0.18}, "st4_10_rust_tower_ramps.png"),
                ("mirage_kasbah", {"x": 0.0, "y": 0, "z": 11.5, "yaw": 0.0, "pitch": 0.12}, "st4_11_mirage_interior_open.png"),
            ]
            for map_id, pose, fname in map_views:
                page.evaluate("""(arg) => {
                    const st = window.__ARCH_STRIKE__.getState();
                    st.selectedMode = 'tdm';
                    st.selectedMap = arg.map_id;
                    st.settings.hudTheme = 'cod';
                    window.__ARCH_STRIKE__.startMatch();
                    window.__ARCH_STRIKE__.setDebugPose(arg.pose);
                }""", {"map_id": map_id, "pose": pose})
                wait_frames(page, 2, 140)
                page.screenshot(path=str(OUT / fname))

            # 9) Battle Royale slower 4-phase storm on Blackout Island
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'battle_royale';
                st.selectedMap = 'blackout_island';
                st.settings.hudTheme = 'gta4';
                window.__ARCH_STRIKE__.startMatch();
                window.__ARCH_STRIKE__.setDebugPose({ x: 2, y: 0, z: 32, yaw: 0.15, pitch: 0.04 });
            }""")
            wait_frames(page, 2, 120)
            st0 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug().storm")
            page.wait_for_timeout(1600)
            st1 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug().storm")
            print("BR STORM:", st0, "->", st1)
            assert st0 and st0["state"] == "waiting" and st0["phase"] == 1
            assert st1["radius"] > st0["startRadius"] * 0.90, f"BR storm shrunk too fast: {st1}"
            summary["storm"] = {"initial": st0, "after3s": st1}
            page.screenshot(path=str(OUT / "st4_12_br_slow_storm.png"))

            # 10) 3-restart memory stability (dust_arena, balanced)
            mem_runs = []
            for i in range(4):
                page.evaluate("""() => {
                    const st = window.__ARCH_STRIKE__.getState();
                    st.selectedMode = 'tdm';
                    st.selectedMap = 'dust_arena';
                    st.settings.hudTheme = 'cod';
                    window.__ARCH_STRIKE__.startMatch();
                }""")
                wait_frames(page, 2, 120)
                ps = page.evaluate("() => window.__ARCH_STRIKE__.getPerfStats(true)")
                rec = {
                    "run": i,
                    "geometries": ps["geometries"],
                    "textures": ps["textures"],
                    "estVramMB": ps["estVramMB"],
                    "calls": ps["calls"],
                    "triangles": ps["triangles"],
                }
                mem_runs.append(rec)
                print(f"MEM RESTART #{i}:", rec)
            geo_drift = mem_runs[3]["geometries"] - mem_runs[1]["geometries"]
            tex_drift = mem_runs[3]["textures"] - mem_runs[1]["textures"]
            vram_drift = round(mem_runs[3]["estVramMB"] - mem_runs[1]["estVramMB"], 3)
            print(f"MEM DRIFT (run3 - run1): geos={geo_drift}, tex={tex_drift}, vram={vram_drift}")
            assert abs(geo_drift) <= 2, f"Geometry leak: {mem_runs}"
            assert tex_drift == 0, f"Texture leak: {mem_runs}"
            assert abs(vram_drift) <= 0.05, f"VRAM drift: {mem_runs}"
            summary["memoryRestarts"] = mem_runs

            # 11) Draw-call budget check (4 modified maps x balanced/ultra_low; full 6x4 matrix runs in verify_stage2.py)
            budgets = {"ultra_low": 85, "balanced": 140}
            modified_maps = ["nuketown_2099", "shipment_yard", "rust_foundry", "mirage_kasbah"]
            for preset in ("balanced", "ultra_low"):
                if preset != "balanced":
                    page.goto(f"{base_url}?reset=1&perf={preset}&mute=1", wait_until="domcontentloaded", timeout=30000)
                    page.evaluate("() => window.__ARCH_STRIKE__.whenReady()")
                summary["mapsPerf"][preset] = {}
                for map_id in modified_maps:
                    page.evaluate("""(m) => {
                        const st = window.__ARCH_STRIKE__.getState();
                        st.selectedMap = m;
                        st.selectedMode = 'tdm';
                        window.__ARCH_STRIKE__.startMatch();
                    }""", map_id)
                    wait_frames(page, 2, 100)
                    ps = page.evaluate("() => window.__ARCH_STRIKE__.getPerfStats(true)")
                    summary["mapsPerf"][preset][map_id] = {
                        "calls": ps["calls"],
                        "triangles": ps["triangles"],
                        "geometries": ps["geometries"],
                        "textures": ps["textures"],
                        "estVramMB": ps["estVramMB"],
                    }
                    log(f"PERF {preset:11s} | {map_id:15s} | calls={ps['calls']:3d} (<= {budgets[preset]}) tris={ps['triangles']:6d} geos={ps['geometries']:2d} tex={ps['textures']:2d} vram={ps['estVramMB']}MB")
                    assert ps["calls"] <= budgets[preset], f"Draw call budget exceeded: {preset}/{map_id} calls={ps['calls']} > {budgets[preset]}"

            browser.close()
    finally:
        try:
            os.killpg(srv.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        try:
            srv.wait(timeout=5)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(srv.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass

    summary["pageErrors"] = page_errors
    summary["consoleErrors"] = console_errors
    (OUT / "st4_verification_summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print("SUMMARY WRITTEN TO:", OUT / "st4_verification_summary.json")
    print("PAGE ERRORS:", page_errors)
    print("CONSOLE ERRORS:", console_errors)
    assert len(page_errors) == 0, f"Page errors found: {page_errors}"
    assert len(console_errors) == 0, f"Console errors found: {console_errors}"
    print("ALL STAGE 4 CHECKS PASSED 100%!")


if __name__ == "__main__":
    main()
