"""Arch Strike 2.0 Vertical Slice Go/No-Go verification & visual capture script."""
import json
import os
import signal
import subprocess
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("ARCH_STRIKE_SHOTS_DIR", str(REPO_ROOT / ".tmp-vs")))
OUT.mkdir(parents=True, exist_ok=True)
PORT = int(os.environ.get("ARCH_STRIKE_VS_PORT", "4190"))


def wait_for_ads(page, target_blend=0.92, timeout_s=18.0):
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
    summary = {}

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

            # 1) Asset Preload & Gunsmith 3D Contrast
            asset_stats = page.evaluate("""async () => {
                await window.__ARCH_STRIKE__.whenReady();
                return window.__ARCH_STRIKE__.getAssetStats();
            }""")
            print("ASSET STATS:", asset_stats)
            assert asset_stats["loadedCount"] == asset_stats["totalManifestAssets"] and asset_stats["loadedCount"] >= 31, f"Expected all GLBs loaded, got {asset_stats}"
            assert len(asset_stats["failedIds"]) == 0, f"Failed GLBs: {asset_stats['failedIds']}"
            summary["assetStats"] = asset_stats

            # Default matte dark M4A1 contrast check
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.weaponConfigs.m4a1 = {
                    attachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
                    zones: { receiver: '#32363d', barrel: '#22252a', stock: '#2a2e34', mag: '#24282e' },
                    camo: 'solid', finish: 'matte', reticle: 'dot', reticleColor: '#ef4444', charm: 'dogtag', tracer: 'default'
                };
                window.__ARCH_STRIKE__.showView('armory');
            }""")
            page.wait_for_timeout(700)
            page.click('.slot-box[data-slot="primary"] [data-customize]')
            page.wait_for_timeout(1400)
            page.screenshot(path=str(OUT / "vs_01_gunsmith_m4a1_contrast.png"))

            # P320 + Reflex + Silencer in Gunsmith
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.weaponConfigs.p320 = {
                    attachments: { optic: 'reflex', muzzle: 'tactical_silencer', barrel: 'standard', underbarrel: 'none', laser: 'green_5mw', magazine: 'standard', stock: 'standard' },
                    zones: { receiver: '#b89f78', barrel: '#252a32', stock: '#3a342c', mag: '#23272e' },
                    camo: 'solid', finish: 'matte', reticle: 'dot', reticleColor: '#22c55e', charm: 'none', tracer: 'default'
                };
                window.__ARCH_STRIKE__.showView('armory');
            }""")
            page.wait_for_timeout(600)
            page.click('.slot-box[data-slot="secondary"] [data-customize]')
            page.wait_for_timeout(1400)
            page.screenshot(path=str(OUT / "vs_01b_gunsmith_p320.png"))

            # 2) 3-Restart Memory Leak Check on Dust Arena (balanced, TDM, 10 bots)
            mem_readings = []
            for run_idx in range(4):
                page.evaluate("""() => {
                    const st = window.__ARCH_STRIKE__.getState();
                    st.selectedMode = 'tdm';
                    st.selectedMap = 'dust_arena';
                    st.settings.hudTheme = 'cod';
                    window.__ARCH_STRIKE__.startMatch();
                }""")
                page.wait_for_timeout(1100)
                page.mouse.move(640, 360)
                for _ in range(3):
                    page.mouse.click(640, 360)
                    page.wait_for_timeout(120)
                page.wait_for_timeout(350)
                mem = page.evaluate("() => window.__ARCH_STRIKE__.getPerfStats(true)")
                rec = {
                    "run": run_idx,
                    "geometries": mem["geometries"],
                    "textures": mem["textures"],
                    "jsHeapMB": mem["jsHeapMB"],
                    "estVramMB": mem["estVramMB"],
                    "calls": mem["calls"],
                    "triangles": mem["triangles"],
                }
                mem_readings.append(rec)
                print(f"MEM RESTART #{run_idx}:", rec)

            geo_drift = mem_readings[3]["geometries"] - mem_readings[1]["geometries"]
            tex_drift = mem_readings[3]["textures"] - mem_readings[1]["textures"]
            print(f"MEMORY DRIFT (run3 - run1): geometries={geo_drift}, textures={tex_drift}")
            assert geo_drift <= 2, f"Geometry leak detected across 3 restarts: {mem_readings}"
            assert tex_drift <= 2, f"Texture leak detected across 3 restarts: {mem_readings}"
            summary["memoryRestarts"] = mem_readings
            summary["memoryDrift"] = {"geometries": geo_drift, "textures": tex_drift}

            # 3) Dust Arena exterior, tunnel/catwalk, and GLB soldier combat + FxPool
            page.evaluate("""() => {
                window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: 26, yaw: 0.08, pitch: -0.02 });
            }""")
            page.wait_for_timeout(700)
            dbg_ext = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            print("DUST ARENA EXTERIOR:", dbg_ext)
            assert dbg_ext["isModularGlb"] is True
            assert dbg_ext["hasFpArms"] is True
            assert dbg_ext["hasDustParticles"] is True
            assert dbg_ext["bots"]["skinnedGlbCount"] >= 8
            page.screenshot(path=str(OUT / "vs_02_dust_arena_exterior.png"))

            # Tunnel / B-lane arch + railings view
            page.evaluate("""() => {
                window.__ARCH_STRIKE__.setDebugPose({ x: -16, y: 0, z: 8, yaw: 1.25, pitch: 0.02 });
            }""")
            page.wait_for_timeout(700)
            page.screenshot(path=str(OUT / "vs_02b_dust_arena_tunnel.png"))

            # Combat view with GLB enemy soldier directly ahead (unobstructed x=-8 lane) + explosion + burst fire
            page.evaluate("""() => {
                window.__ARCH_STRIKE__.setDebugPose({
                    x: -8, y: 0, z: 22, yaw: 0.0, pitch: 0.0,
                    placeEnemyAhead: { dist: 7.5, y: 0 },
                    spawnExplosionAhead: true
                });
            }""")
            page.mouse.move(640, 360)
            page.mouse.down(button="left")
            page.wait_for_timeout(320)
            page.mouse.up(button="left")
            page.wait_for_timeout(120)
            dbg_fx = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            print("COMBAT FX:", dbg_fx["fxActive"], "BOTS:", dbg_fx["bots"])
            fx_total = sum(dbg_fx["fxActive"].values()) if dbg_fx.get("fxActive") else 0
            assert fx_total > 0, f"Expected active FxPool instances during combat, got {dbg_fx['fxActive']}"
            page.screenshot(path=str(OUT / "vs_03_combat_soldiers_glb.png"))
            summary["combatFx"] = dbg_fx["fxActive"]

            # 4) ADS Alignment checks across M4A1 optics & P320 optics + FLIR on animated SkinnedMesh
            ads_results = {}

            def test_optic(weapon_slot, weapon_id, optic_id, underbarrel="none", capture_name=None, flir_check=False):
                page.evaluate("""(arg) => {
                    const st = window.__ARCH_STRIKE__.getState();
                    st.settings.toggleAds = false;
                    const cfg = st.weaponConfigs[arg.weapon_id] || {
                        attachments: {}, zones: {}, camo: 'solid', finish: 'matte', reticle: 'dot', reticleColor: '#ef4444', charm: 'dogtag', tracer: 'default'
                    };
                    cfg.attachments = {
                        ...cfg.attachments,
                        optic: arg.optic_id,
                        underbarrel: arg.underbarrel,
                        muzzle: arg.weapon_id === 'm4a1' ? 'muzzle_brake' : 'tactical_silencer',
                        magazine: 'standard',
                        stock: 'standard',
                        barrel: 'standard',
                        laser: arg.optic_id === 'reflex' ? 'green_5mw' : 'none',
                    };
                    if (arg.weapon_id === 'm4a1') cfg.charm = 'dogtag';
                    st.weaponConfigs[arg.weapon_id] = cfg;
                    window.__ARCH_STRIKE__.startMatch();
                    if (arg.weapon_slot === 'secondary') {
                        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2' }));
                    }
                    if (arg.flir_check) {
                        window.__ARCH_STRIKE__.setDebugPose({ x: -8, y: 0, z: 24, yaw: 0.0, pitch: 0.0, placeEnemyAhead: { dist: 12, y: 0 } });
                    } else {
                        window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: 26, yaw: 0.05, pitch: 0.0 });
                    }
                }""", {"weapon_slot": weapon_slot, "weapon_id": weapon_id, "optic_id": optic_id, "underbarrel": underbarrel, "flir_check": flir_check})
                page.wait_for_timeout(850)
                page.mouse.move(640, 360)
                page.mouse.down(button="right")
                dbg = wait_for_ads(page, target_blend=0.90 if optic_id in ("scope_6x", "thermal") else 0.96, timeout_s=18.0)
                print(f"ADS {weapon_id}:{optic_id} ->", dbg)

                key = f"{weapon_id}:{optic_id}"
                ads_results[key] = {
                    "adsBlend": dbg["adsBlend"],
                    "adsAlignErr": dbg["adsAlignErr"],
                    "vmVisible": dbg["vmVisible"],
                    "armsVisible": dbg["armsVisible"],
                    "thermalActive": dbg["thermalActive"],
                    "thermalHighlightedMeshes": dbg["bots"]["thermalHighlightedMeshes"],
                }

                if optic_id in ("scope_6x", "thermal"):
                    assert dbg["vmVisible"] is False, f"Expected viewmodel hidden on {key}"
                    assert dbg["armsVisible"] is False, f"Expected arms hidden on {key}"
                    assert page.locator(".scope-overlay:not(.hidden)").count() == 1, f"Scope overlay missing on {key}"
                    if flir_check:
                        assert dbg["thermalActive"] is True, "Expected thermalActive=True on FLIR ADS"
                        assert dbg["bots"]["thermalHighlightedMeshes"] > 0, "Expected FLIR-highlighted bot meshes"
                        t_a = dbg["bots"]["sampleAnimTime"]
                        t_b = t_a
                        dbg2 = dbg
                        deadline_flir = time.time() + 8.0
                        while time.time() < deadline_flir:
                            page.wait_for_timeout(350)
                            dbg2 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
                            t_b = dbg2["bots"]["sampleAnimTime"]
                            if t_a is not None and t_b is not None and t_b != t_a:
                                break
                        print(f"FLIR ANIM CHECK: sampleAnimTime {t_a} -> {t_b}, thermalMeshes={dbg2['bots']['thermalHighlightedMeshes']}")
                        assert t_a is not None and t_b is not None and t_b != t_a, f"Expected SkinnedMesh anim to advance under FLIR ({t_a} -> {t_b})"
                        ads_results[key]["sampleAnimTimeA"] = t_a
                        ads_results[key]["sampleAnimTimeB"] = t_b
                else:
                    assert dbg["vmVisible"] is True, f"Expected viewmodel visible on {key}"
                    assert dbg["armsVisible"] is True, f"Expected FP arms visible on {key}"
                    assert abs(dbg["adsAlignErr"]["x"]) < 0.015, f"ADS X misaligned on {key}: {dbg['adsAlignErr']}"
                    assert abs(dbg["adsAlignErr"]["y"]) < 0.015, f"ADS Y misaligned on {key}: {dbg['adsAlignErr']}"

                if capture_name:
                    page.screenshot(path=str(OUT / capture_name))

                page.mouse.up(button="right")
                page.wait_for_timeout(250)

            test_optic("primary", "m4a1", "iron", "none")
            test_optic("primary", "m4a1", "reflex", "vertical_grip", "vs_04_ads_m4a1_arms.png")
            test_optic("primary", "m4a1", "acog", "angled_grip")
            test_optic("primary", "m4a1", "scope_6x", "none")
            test_optic("primary", "m4a1", "thermal", "none", "vs_04c_flir_skinned_soldier.png", flir_check=True)
            test_optic("secondary", "p320", "iron", "none")
            test_optic("secondary", "p320", "reflex", "none", "vs_04b_ads_p320_arms.png")
            summary["adsResults"] = ads_results

            # 5) KeyI Weapon Inspection & KeyR Multi-phase Reload on M4A1
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.weaponConfigs.m4a1.attachments.optic = 'reflex';
                st.weaponConfigs.m4a1.attachments.underbarrel = 'vertical_grip';
                st.weaponConfigs.m4a1.charm = 'dogtag';
                window.__ARCH_STRIKE__.startMatch();
                window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: 26, yaw: 0.05, pitch: 0.0 });
            }""")
            page.wait_for_timeout(900)
            page.keyboard.press("KeyI")
            deadline_ins = time.time() + 14.0
            dbg_ins = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            while time.time() < deadline_ins:
                t_ins = dbg_ins.get("inspectTimer", 0)
                if 0 < t_ins <= 2.05:
                    break
                page.wait_for_timeout(250)
                dbg_ins = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            print("INSPECT CHECK:", dbg_ins["inspectTimer"], dbg_ins["activeWeaponId"])
            assert dbg_ins["inspectTimer"] > 0, f"Expected inspectTimer > 0 after KeyI, got {dbg_ins}"
            page.screenshot(path=str(OUT / "vs_05_inspect_m4a1.png"))

            # Fire burst then reload
            page.mouse.move(640, 360)
            page.mouse.down(button="left")
            page.wait_for_timeout(550)
            page.mouse.up(button="left")
            page.wait_for_timeout(350)
            hud_pre = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()")
            assert hud_pre["mag"] < hud_pre["magSize"], f"Expected mag < magSize before reload: {hud_pre['mag']}/{hud_pre['magSize']}"
            page.keyboard.press("KeyR")
            page.wait_for_timeout(350)
            dbg_rel = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            print("RELOAD START:", dbg_rel["reloading"], dbg_rel["reloadTimer"])
            assert dbg_rel["reloading"] is True, "Expected reloading=True after KeyR"

            deadline = time.time() + 36.0
            hud_post = None
            while time.time() < deadline:
                hud_post = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()")
                if hud_post and not hud_post["reloading"] and hud_post["mag"] == hud_post["magSize"]:
                    break
                page.wait_for_timeout(250)
            print("RELOAD END:", hud_post["reloading"], f"{hud_post['mag']}/{hud_post['magSize']}")
            assert hud_post["reloading"] is False and hud_post["mag"] == hud_post["magSize"], f"Reload did not complete: {hud_post}"

            summary["inspectAndReload"] = {
                "inspectTimerSeen": dbg_ins["inspectTimer"],
                "preReloadMag": hud_pre["mag"],
                "postReloadMag": hud_post["mag"],
                "magSize": hud_post["magSize"],
            }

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

    (OUT / "vs_verification_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print("PAGE ERRORS:", page_errors)
    print("CONSOLE ERRORS:", console_errors)
    assert len(page_errors) == 0, f"Page errors found: {page_errors}"
    assert len(console_errors) == 0, f"Console errors found: {console_errors}"
    print("ALL VERTICAL SLICE GO/NO-GO CHECKS PASSED!")


if __name__ == "__main__":
    main()
