"""Arch Strike 2.0 Stage 2 + Vertical Slice Mini-Polish comprehensive verification & screenshot suite."""
import json
import os
import signal
import subprocess
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("ARCH_STRIKE_SHOTS_DIR", str(REPO_ROOT / ".tmp-stage2")))
OUT.mkdir(parents=True, exist_ok=True)
PORT = int(os.environ.get("ARCH_STRIKE_ST2_PORT", "4191"))


def wait_frames(page, n=3, extra_ms=350):
    page.evaluate(f"""async () => {{
        for (let i = 0; i < {n}; i++) {{
            await new Promise(r => requestAnimationFrame(r));
        }}
    }}""")
    if extra_ms > 0:
        page.wait_for_timeout(extra_ms)


def wait_for_ads(page, target_blend=0.95, timeout_s=18.0):
    deadline = time.time() + timeout_s
    last = None
    while time.time() < deadline:
        last = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
        if last and last.get("adsBlend", 0) >= target_blend and last.get("drawTimer", 0) <= 0.02:
            return last
        page.wait_for_timeout(200)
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
    summary = {"polish": {}, "mapsPerf": {}, "memoryRestarts": [], "modes": {}}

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
            base_url = f"http://127.0.0.1:{PORT}/"

            # 1) Lobby 1366x768 check (no bottom clipping on [I] Inspeccionar)
            page = browser.new_page(viewport={"width": 1366, "height": 768})
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)

            page.goto(f"{base_url}?reset=1&perf=balanced&mute=1", wait_until="domcontentloaded", timeout=30000)
            page.wait_for_timeout(1200)
            asset_stats = page.evaluate("""async () => {
                await window.__ARCH_STRIKE__.whenReady();
                return window.__ARCH_STRIKE__.getAssetStats();
            }""")
            print("ASSET STATS:", asset_stats)
            assert asset_stats["loadedCount"] == asset_stats["totalManifestAssets"] and asset_stats["loadedCount"] >= 55
            assert len(asset_stats["failedIds"]) == 0
            summary["assetStats"] = asset_stats

            ctrl_box = page.evaluate("""() => {
                const el = document.querySelector('.controls-mini');
                if (!el) return null;
                const r = el.getBoundingClientRect();
                return { top: r.top, bottom: r.bottom, vh: window.innerHeight, text: el.innerText };
            }""")
            print("LOBBY 1366x768 CONTROLS:", ctrl_box["bottom"], "/", ctrl_box["vh"])
            assert "Inspeccionar" in ctrl_box["text"], "Missing Inspeccionar hint in Lobby"
            assert ctrl_box["bottom"] <= ctrl_box["vh"] + 1, f"Lobby controls clipped at 1366x768: {ctrl_box}"
            summary["polish"]["lobby1366x768Bottom"] = round(ctrl_box["bottom"], 1)
            page.screenshot(path=str(OUT / "st2_01_lobby_1366x768.png"))

            # Switch to standard 1280x720 for gameplay/perf checks
            page.set_viewport_size({"width": 1280, "height": 720})

            # 2) Vertical Slice 6 polish checks
            # 2a) Dust Arena grounded canopies
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'tdm';
                st.selectedMap = 'dust_arena';
                st.settings.hudTheme = 'cod';
                window.__ARCH_STRIKE__.startMatch();
                window.__ARCH_STRIKE__.setDebugPose({ x: 8, y: 0, z: -13, yaw: 2.48, pitch: 0.06 });
            }""")
            wait_frames(page, 4, 500)
            page.screenshot(path=str(OUT / "st2_02_dust_canopy.png"))

            # 2b) Sprint-to-fire check
            page.keyboard.down("ShiftLeft")
            page.keyboard.down("KeyW")
            deadline_sp = time.time() + 10.0
            sp_on = 0.0
            while time.time() < deadline_sp:
                dbg = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
                sp_on = dbg.get("sprintPoseBlend", 0)
                if sp_on >= 0.35:
                    break
                page.wait_for_timeout(150)
            print("SPRINT ON BLEND:", sp_on)
            assert sp_on >= 0.35, f"Expected sprintPoseBlend >= 0.35 while sprinting, got {sp_on}"

            page.mouse.move(640, 360)
            page.mouse.down(button="left")
            deadline_sf = time.time() + 8.0
            sp_fire = sp_on
            while time.time() < deadline_sf:
                dbg = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
                sp_fire = dbg.get("sprintPoseBlend", 1.0)
                if sp_fire <= 0.25:
                    break
                page.wait_for_timeout(120)
            page.mouse.up(button="left")
            page.keyboard.up("KeyW")
            page.keyboard.up("ShiftLeft")
            print("SPRINT-TO-FIRE BLEND:", sp_fire)
            assert sp_fire <= 0.25, f"Expected sprint-to-fire to drop sprintPoseBlend <= 0.25, got {sp_fire}"
            summary["polish"]["sprintOnBlend"] = sp_on
            summary["polish"]["sprintFireBlend"] = sp_fire

            # 2c) P320 ADS clean left hand + star muzzle flash
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.settings.toggleAds = false;
                st.weaponConfigs.p320 = {
                    attachments: { optic: 'reflex', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
                    zones: { receiver: '#b89f78', barrel: '#252a32', stock: '#3a342c', mag: '#23272e' },
                    camo: 'solid', finish: 'matte', reticle: 'dot', reticleColor: '#22c55e', charm: 'none', tracer: 'default'
                };
                window.__ARCH_STRIKE__.startMatch();
                window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2' }));
                window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: 26, yaw: 0.02, pitch: 0.0 });
            }""")
            wait_frames(page, 3, 400)
            page.mouse.down(button="right")
            dbg_p320 = wait_for_ads(page, target_blend=0.95)
            page.mouse.down(button="left")
            page.wait_for_timeout(180)
            page.screenshot(path=str(OUT / "st2_03_p320_ads_polish.png"))
            page.mouse.up(button="left")
            page.mouse.up(button="right")
            summary["polish"]["p320AdsAlignErr"] = dbg_p320["adsAlignErr"]

            # 2d) KA-BAR melee pose & swing
            page.evaluate("""() => {
                window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: 26, yaw: 0.0, pitch: 0.0 });
                window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit3' }));
            }""")
            wait_frames(page, 5, 500)
            page.mouse.move(640, 360)
            page.mouse.down(button="left")
            page.wait_for_timeout(80)
            page.screenshot(path=str(OUT / "st2_04_kabar_melee.png"))
            page.mouse.up(button="left")

            # 2e) Five-seveN procedural fallback secondary check
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.loadouts[st.activeLoadout].secondary = 'fiveseven';
                window.__ARCH_STRIKE__.startMatch();
                window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2' }));
                window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: 26, yaw: 0.0, pitch: 0.0 });
            }""")
            wait_frames(page, 5, 600)
            dbg_fs = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            print("FIVE-SEVEN CHECK:", dbg_fs["activeWeaponId"], dbg_fs["isModularGlb"])
            page.screenshot(path=str(OUT / "st2_05_fiveseven_fallback.png"))
            # Restore default P320
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.loadouts[st.activeLoadout].secondary = 'p320';
            }""")

            # 2f) Soft Fresnel explosion spheres & stylized hit streaks
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMap = 'dust_arena';
                st.selectedMode = 'tdm';
                window.__ARCH_STRIKE__.startMatch();
                window.__ARCH_STRIKE__.setDebugPose({
                    x: -8, y: 0, z: 22, yaw: 0.0, pitch: 0.0,
                    placeEnemyAhead: { dist: 8.5, y: 0 },
                    spawnExplosionAhead: true
                });
            }""")
            page.mouse.down(button="left")
            wait_frames(page, 3, 250)
            page.mouse.up(button="left")
            page.screenshot(path=str(OUT / "st2_06_fx_fresnel_explosion.png"))

            # 3) Capture all 5 renovated maps & check Blackout rotating radar
            map_shots = [
                ("nuketown_2099", "tdm", {"x": 0, "y": 0, "z": 12, "yaw": 0.16, "pitch": 0.06}, "st2_07_nuketown_exterior.png"),
                ("nuketown_2099", "tdm", {"x": 0, "y": 0, "z": 20, "yaw": 0.0, "pitch": 0.12}, "st2_07b_nuketown_interior.png"),
                ("shipment_yard", "tdm", {"x": -11, "y": 0, "z": 11, "yaw": -0.68, "pitch": 0.08}, "st2_08_shipment_yard.png"),
                ("rust_foundry", "tdm", {"x": 18, "y": 0, "z": 24, "yaw": 0.65, "pitch": 0.14}, "st2_09_rust_foundry.png"),
                ("mirage_kasbah", "tdm", {"x": -8, "y": 0, "z": 29, "yaw": -0.25, "pitch": 0.08}, "st2_10_mirage_kasbah.png"),
                ("blackout_island", "tdm", {"x": 14, "y": 0, "z": -10, "yaw": -0.78, "pitch": 0.18}, "st2_11_blackout_island.png"),
            ]
            for map_id, mode_id, pose, fname in map_shots:
                page.evaluate("""(arg) => {
                    const st = window.__ARCH_STRIKE__.getState();
                    st.selectedMap = arg.map_id;
                    st.selectedMode = arg.mode_id;
                    st.settings.hudTheme = 'cod';
                    window.__ARCH_STRIKE__.startMatch();
                    window.__ARCH_STRIKE__.setDebugPose(arg.pose);
                }""", {"map_id": map_id, "mode_id": mode_id, "pose": pose})
                wait_frames(page, 4, 550)
                if map_id == "blackout_island":
                    a1 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
                    wait_frames(page, 4, 450)
                    a2 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
                    print("BLACKOUT RADAR:", a1.get("animatedMapCount"), a1.get("radarAngle"), "->", a2.get("radarAngle"))
                    assert a1.get("animatedMapCount", 0) >= 1, "Blackout Island missing animatedObjects"
                    assert a2.get("radarAngle") != a1.get("radarAngle"), f"Radar dish did not rotate: {a1.get('radarAngle')} -> {a2.get('radarAngle')}"
                    summary["blackoutRadar"] = {"a1": a1.get("radarAngle"), "a2": a2.get("radarAngle")}
                page.screenshot(path=str(OUT / fname))

            # 4) Upgraded Game Modes screenshots
            # 4a) Zombies stations (Mystery Box + Ammo Crate + Perks) on Nuketown 2099
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMap = 'nuketown_2099';
                st.selectedMode = 'zombies';
                st.zombieBots = 1;
                window.__ARCH_STRIKE__.startMatch();
                window.__ARCH_STRIKE__.setDebugPose({ x: 3.5, y: 0, z: 20, yaw: 0.45, pitch: -0.05 });
            }""")
            wait_frames(page, 4, 550)
            page.screenshot(path=str(OUT / "st2_12_mode_zombies_stations.png"))
            summary["modes"]["zombiesStationsChecked"] = True

            # 4b) Battle Royale energy-barrier storm + instanced loot chests on Blackout Island
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMap = 'blackout_island';
                st.selectedMode = 'battle_royale';
                st.settings.hudTheme = 'gta4';
                window.__ARCH_STRIKE__.startMatch();
                window.__ARCH_STRIKE__.setDebugPose({ x: 2, y: 0, z: 32, yaw: 0.15, pitch: 0.04 });
            }""")
            wait_frames(page, 4, 550)
            br_stats = page.evaluate("() => window.__ARCH_STRIKE__.getPerfStats(true)")
            print("BR BLACKOUT STATS:", br_stats["calls"], br_stats["triangles"], br_stats["estVramMB"])
            summary["modes"]["brBlackout"] = {"calls": br_stats["calls"], "tris": br_stats["triangles"], "estVramMB": br_stats["estVramMB"]}
            page.screenshot(path=str(OUT / "st2_13_mode_br_storm_loot.png"))

            # 4c) CTF waving flag on Mirage Kasbah
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMap = 'mirage_kasbah';
                st.selectedMode = 'ctf';
                st.settings.hudTheme = 'cod';
                window.__ARCH_STRIKE__.startMatch();
                window.__ARCH_STRIKE__.setDebugPose({ x: 4.5, y: 0, z: 31.0, yaw: 2.50, pitch: 0.08 });
            }""")
            wait_frames(page, 4, 550)
            page.screenshot(path=str(OUT / "st2_14_mode_ctf_flag.png"))

            # 4d) Domination tactical capture ring + beacon on Rust Foundry
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMap = 'rust_foundry';
                st.selectedMode = 'domination';
                window.__ARCH_STRIKE__.startMatch();
                window.__ARCH_STRIKE__.setDebugPose({ x: -15.0, y: 0, z: 9.0, yaw: 0.785, pitch: -0.04 });
            }""")
            wait_frames(page, 4, 550)
            page.screenshot(path=str(OUT / "st2_15_mode_domination.png"))

            # 5) Real draw-call budget matrix across ALL 6 maps x 4 presets
            budgets = {"ultra_low": 85, "performance": 100, "balanced": 140, "high": 200}
            all_maps = ["dust_arena", "nuketown_2099", "shipment_yard", "rust_foundry", "mirage_kasbah", "blackout_island"]
            for preset in ("ultra_low", "performance", "balanced", "high"):
                page.goto(f"{base_url}?reset=1&perf={preset}&mute=1", wait_until="domcontentloaded", timeout=30000)
                page.evaluate("() => window.__ARCH_STRIKE__.whenReady()")
                summary["mapsPerf"][preset] = {}
                for map_id in all_maps:
                    page.evaluate("""(m) => {
                        const st = window.__ARCH_STRIKE__.getState();
                        st.selectedMap = m;
                        st.selectedMode = 'tdm';
                        window.__ARCH_STRIKE__.startMatch();
                    }""", map_id)
                    wait_frames(page, 3, 280)
                    ps = page.evaluate("() => window.__ARCH_STRIKE__.getPerfStats(true)")
                    rec = {
                        "calls": ps["calls"],
                        "triangles": ps["triangles"],
                        "geometries": ps["geometries"],
                        "textures": ps["textures"],
                        "estVramMB": ps["estVramMB"],
                    }
                    summary["mapsPerf"][preset][map_id] = rec
                    print(f"PERF {preset:11s} | {map_id:15s} | calls={ps['calls']:3d} (<= {budgets[preset]}) tris={ps['triangles']:6d} geos={ps['geometries']:2d} tex={ps['textures']:2d} vram={ps['estVramMB']}MB")
                    assert ps["calls"] <= budgets[preset], f"Draw call budget exceeded: {preset}/{map_id} calls={ps['calls']} > {budgets[preset]}"

            # 6) Cross-map + 3-restart memory drift check (balanced)
            page.goto(f"{base_url}?reset=1&perf=balanced&mute=1", wait_until="domcontentloaded", timeout=30000)
            page.evaluate("() => window.__ARCH_STRIKE__.whenReady()")
            seq = ["blackout_island", "nuketown_2099", "rust_foundry", "nuketown_2099", "nuketown_2099", "nuketown_2099"]
            for i, m_id in enumerate(seq):
                page.evaluate("""(m) => {
                    const st = window.__ARCH_STRIKE__.getState();
                    st.selectedMap = m;
                    st.selectedMode = m === 'blackout_island' ? 'battle_royale' : 'tdm';
                    window.__ARCH_STRIKE__.startMatch();
                }""", m_id)
                wait_frames(page, 3, 300)
                ps = page.evaluate("() => window.__ARCH_STRIKE__.getPerfStats(true)")
                row = {"run": i, "map": m_id, "geometries": ps["geometries"], "textures": ps["textures"], "estVramMB": ps["estVramMB"]}
                summary["memoryRestarts"].append(row)
                print(f"MEM #{i} ({m_id}):", row)
            # Compare identical map runs: run #1 vs #3/#4/#5 (nuketown_2099)
            nuke_runs = [r for r in summary["memoryRestarts"] if r["map"] == "nuketown_2099"]
            drift_geo = nuke_runs[-1]["geometries"] - nuke_runs[0]["geometries"]
            geo_span = max(r["geometries"] for r in nuke_runs) - min(r["geometries"] for r in nuke_runs)
            drift_tex = nuke_runs[-1]["textures"] - nuke_runs[0]["textures"]
            drift_vram = round(nuke_runs[-1]["estVramMB"] - nuke_runs[0]["estVramMB"], 3)
            summary["memoryDrift"] = {
                "geometries": drift_geo,
                "geoSpan": geo_span,
                "textures": drift_tex,
                "estVramMB": drift_vram,
            }
            print(f"MEM DRIFT (nuketown last - first): geometries={drift_geo}, geoSpan={geo_span}, textures={drift_tex}, estVramMB={drift_vram}")
            assert abs(drift_geo) <= 2 and geo_span <= 3, f"Geometry leak across map switches/restarts: drift={drift_geo}, span={geo_span}, runs={nuke_runs}"
            assert drift_tex == 0, f"Texture leak across map switches/restarts: {drift_tex}"
            assert abs(drift_vram) <= 0.05, f"VRAM drift across map switches/restarts: {drift_vram}"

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

    (OUT / "st2_verification_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("PAGE ERRORS:", page_errors)
    print("CONSOLE ERRORS:", console_errors)
    assert len(page_errors) == 0, f"Page errors found: {page_errors}"
    assert len(console_errors) == 0, f"Console errors found: {console_errors}"
    print("ALL STAGE 2 CHECKS PASSED!")


if __name__ == "__main__":
    main()
