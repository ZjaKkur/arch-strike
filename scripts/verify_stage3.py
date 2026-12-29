"""Arch Strike 2.0 Stage 3 + Persistent Disk Save comprehensive verification & screenshot suite."""
import json
import os
import sys
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "arch"))

from arch_strike_arch.server import LocalAssetServer  # noqa: E402

OUT = Path(os.environ.get("ARCH_STRIKE_SHOTS_DIR", str(REPO_ROOT / ".tmp-stage3")))
OUT.mkdir(parents=True, exist_ok=True)


def wait_frames(page, n=4, extra_ms=350):
    page.evaluate(f"""async () => {{
        for (let i = 0; i < {n}; i++) {{
            await new Promise(r => requestAnimationFrame(r));
        }}
    }}""")
    if extra_ms > 0:
        page.wait_for_timeout(extra_ms)


def wait_for_draw(page, timeout_s=8.0):
    deadline = time.time() + timeout_s
    last = None
    while time.time() < deadline:
        last = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
        if last and last.get("drawTimer", 0) <= 0.02:
            return last
        page.wait_for_timeout(120)
    return last


def wait_for_ads(page, target_blend=0.95, timeout_s=18.0):
    deadline = time.time() + timeout_s
    last = None
    while time.time() < deadline:
        last = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
        if last and last.get("adsBlend", 0) >= target_blend and last.get("drawTimer", 0) <= 0.02:
            return last
        page.wait_for_timeout(180)
    return last


def open_gunsmith(page, slot_name, weapon_id):
    page.evaluate("() => window.__ARCH_STRIKE__.showView('armory')")
    page.wait_for_timeout(90)
    page.locator(f'.slot-box[data-slot="{slot_name}"]').click()
    page.wait_for_timeout(90)
    if slot_name == "primary":
        # Reset category filter to "all" so any weapon card is visible
        all_btn = page.locator('.cat-btn[data-cat="all"]')
        if all_btn.count() > 0:
            all_btn.click()
            page.wait_for_timeout(80)
    page.locator(f'.w-card[data-pick="{weapon_id}"]').click()
    page.wait_for_timeout(90)
    page.locator(f'[data-customize="{weapon_id}"]').click()
    wait_frames(page, 1, 60)


def start_weapon_in_match(page, slot_name, weapon_id, cfg=None, map_id="dust_arena", mode_id="tdm", skip_draw=False):
    page.evaluate("""(arg) => {
        const st = window.__ARCH_STRIKE__.getState();
        st.selectedMode = arg.mode_id;
        st.selectedMap = arg.map_id;
        st.settings.hudTheme = 'cod';
        st.settings.toggleAds = false;
        st.settings.botCount = 4;
        const lo = st.loadouts[st.activeLoadout];
        if (arg.slot_name === 'primary') lo.primary = arg.weapon_id;
        else if (arg.slot_name === 'secondary') lo.secondary = arg.weapon_id;
        else lo.melee = arg.weapon_id;
        if (arg.cfg) {
            const existing = st.weaponConfigs[arg.weapon_id] || {};
            st.weaponConfigs[arg.weapon_id] = { ...existing, ...arg.cfg };
        }
        window.__ARCH_STRIKE__.startMatch();
        const keyCode = arg.slot_name === 'primary' ? 'Digit1' : arg.slot_name === 'secondary' ? 'Digit2' : 'Digit3';
        window.dispatchEvent(new KeyboardEvent('keydown', { code: keyCode }));
        window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: 24, yaw: 0.04, pitch: 0.02 });
    }""", {"slot_name": slot_name, "weapon_id": weapon_id, "cfg": cfg, "map_id": map_id, "mode_id": mode_id})
    if skip_draw:
        wait_frames(page, 1, 40)
        return page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
    wait_frames(page, 2, 90)
    return wait_for_draw(page)


def main():
    dist_dir = REPO_ROOT / "dist"
    page_errors = []
    console_errors = []
    summary = {
        "assetStats": {},
        "multiPortPersistence": {},
        "xssCheck": {},
        "familyAttachments": {},
        "weaponsCheck": {},
        "opticsCheck": {},
        "cycleTimers": {},
        "inspectCheck": {},
        "memoryRestarts": [],
    }

    prev_xdg = os.environ.get("XDG_DATA_HOME")
    with tempfile.TemporaryDirectory(prefix="arch-strike-st3-xdg-") as tmp_xdg:
        os.environ["XDG_DATA_HOME"] = tmp_xdg
        save_path = Path(tmp_xdg) / "arch-strike" / "save_v1.json"

        srv1 = LocalAssetServer(dist_dir, state_file=save_path).start()
        srv2 = None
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
                ctx1 = browser.new_context(viewport={"width": 1280, "height": 720})
                page = ctx1.new_page()
                page.on("pageerror", lambda err: page_errors.append(str(err)))
                page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)

                # 1) Load on Port 1 with ?arch=1 so disk API is active
                page.goto(f"{srv1.base_url}/?arch=1&perf=balanced&mute=1", wait_until="domcontentloaded", timeout=30000)
                page.wait_for_timeout(1200)
                asset_stats = page.evaluate("""async () => {
                    await window.__ARCH_STRIKE__.whenReady();
                    return window.__ARCH_STRIKE__.getAssetStats();
                }""")
                print("ASSET STATS:", asset_stats)
                assert asset_stats["loadedCount"] == asset_stats["totalManifestAssets"] and asset_stats["loadedCount"] >= 98, f"Expected >= 98 GLBs loaded: {asset_stats}"
                assert len(asset_stats["failedIds"]) == 0, f"Failed GLBs: {asset_stats['failedIds']}"
                assert asset_stats["totalSizeMB"] <= 8.0, f"GLB total too big: {asset_stats['totalSizeMB']} MB"
                summary["assetStats"] = asset_stats

                # 2) Custom weapon renaming + XSS safety + Gunsmith 3D showcases
                open_gunsmith(page, "primary", "scar_h")

                # XSS safety test on customName
                xss_payload = "<img src=x onerror=alert(1)>"
                page.locator("#gs-custom-name").fill(xss_payload)
                page.locator("#gs-rename-save").click()
                page.wait_for_timeout(200)
                img_count = page.locator(".gs-title img").count()
                gs_title_xss = page.locator(".gs-title").inner_text()
                print("XSS CHECK:", img_count, repr(gs_title_xss))
                assert img_count == 0, "XSS image element was injected into .gs-title!"
                assert "<img" in gs_title_xss and len(gs_title_xss) <= 24, f"Unexpected sanitized text: {gs_title_xss!r}"
                summary["xssCheck"] = {"imgCount": img_count, "renderedText": gs_title_xss}

                # Rename SCAR-H to "Mi Bestia"
                page.locator("#gs-custom-name").fill("Mi Bestia")
                page.locator("#gs-rename-save").click()
                page.wait_for_timeout(200)
                gs_title = page.locator(".gs-title").inner_text()
                gs_sub = page.locator(".gs-official-sub").inner_text()
                print("GUNSMITH RENAME:", repr(gs_title), "|", repr(gs_sub))
                assert "Mi Bestia" in gs_title, f"Missing custom name in Gunsmith title: {gs_title!r}"
                assert "SCAR-H" in gs_sub, f"Missing official model in Gunsmith sub: {gs_sub!r}"

                # Equip heavy_precision stock on SCAR-H so SCAR precision boot stock + monopod are visible
                page.locator('.gs-slot-btn[data-gs-slot="stock"]').click()
                page.wait_for_timeout(200)
                page.locator('.att-opt[data-att-id="heavy_precision"]').click()
                wait_frames(page, 2, 120)
                page.screenshot(path=str(OUT / "st3_01_gunsmith_scar_h.png"))

                # Showcase other iconic weapon families in Gunsmith 3D
                gs_showcases = [
                    ("primary", "akm", "st3_02_gunsmith_akm.png"),
                    ("secondary", "python357", "st3_03_gunsmith_python357.png"),
                    ("primary", "awp", "st3_04_gunsmith_awp.png"),
                    ("primary", "m249", "st3_05_gunsmith_m249.png"),
                    ("melee", "katana", "st3_06_gunsmith_katana.png"),
                ]
                for slot_name, wid, fname in gs_showcases:
                    open_gunsmith(page, slot_name, wid)
                    page.screenshot(path=str(OUT / fname))

                # Re-equip SCAR-H via real Armory UI so saveState() flushes primary='scar_h' to disk
                page.evaluate("() => window.__ARCH_STRIKE__.showView('armory')")
                page.wait_for_timeout(220)
                page.locator('.slot-box[data-slot="primary"]').click()
                page.wait_for_timeout(180)
                if page.locator('.cat-btn[data-cat="all"]').count() > 0:
                    page.locator('.cat-btn[data-cat="all"]').click()
                    page.wait_for_timeout(160)
                page.locator('.w-card[data-pick="scar_h"]').click()
                page.wait_for_timeout(380)
                armory_text = page.locator("#view-armory").inner_text()
                assert "Mi Bestia" in armory_text and "SCAR-H" in armory_text, "Custom rename missing in Armory"
                page.screenshot(path=str(OUT / "st3_07_armory_renamed.png"))

                page.evaluate("() => window.__ARCH_STRIKE__.showView('lobby')")
                page.wait_for_timeout(300)
                lobby_text = page.locator("#view-lobby").inner_text()
                assert "Mi Bestia" in lobby_text and "SCAR-H" in lobby_text, "Custom rename missing in Lobby"

                # Wait for debounced save flush and verify save_v1.json exists on disk
                page.wait_for_timeout(500)
                assert save_path.is_file(), f"Expected disk save at {save_path}"
                disk_data = json.loads(save_path.read_text(encoding="utf-8"))
                assert disk_data["weaponConfigs"]["scar_h"]["customName"] == "Mi Bestia"
                assert disk_data["weaponConfigs"]["scar_h"]["attachments"]["stock"] == "heavy_precision", f"Port 1 disk missing stock: {disk_data['weaponConfigs']['scar_h']}"

                # 3) Multi-port disk persistence test (new random port = completely empty localStorage origin!)
                port1 = srv1.port
                ctx1.close()
                srv1.stop()
                srv1 = None

                srv2 = LocalAssetServer(dist_dir, state_file=save_path).start()
                port2 = srv2.port
                print(f"MULTI-PORT TEST: port1={port1} -> port2={port2}")
                assert port2 != port1, f"Expected distinct random ports, both got {port1}"

                ctx2 = browser.new_context(viewport={"width": 1280, "height": 720})
                page = ctx2.new_page()
                page.on("pageerror", lambda err: page_errors.append(str(err)))
                page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)

                page.goto(f"{srv2.base_url}/?arch=1&perf=balanced&mute=1", wait_until="domcontentloaded", timeout=30000)
                page.wait_for_timeout(1200)
                persisted = page.evaluate("""async () => {
                    await window.__ARCH_STRIKE__.whenReady();
                    const st = window.__ARCH_STRIKE__.getState();
                    return {
                        scarCustomName: st.weaponConfigs?.scar_h?.customName || '',
                        primary: st.loadouts[st.activeLoadout].primary,
                        scarStock: st.weaponConfigs?.scar_h?.attachments?.stock || '',
                        lsEmptyCheck: st.weaponConfigs?.scar_h?.customName === 'Mi Bestia',
                    };
                }""")
                print("PERSISTED ON PORT 2:", persisted)
                assert persisted["scarCustomName"] == "Mi Bestia", f"Disk save did not persist across ports: {persisted}"
                assert persisted["primary"] == "scar_h", f"Primary loadout did not persist: {persisted}"
                assert persisted["scarStock"] == "heavy_precision", f"SCAR-H stock did not persist: {persisted}"
                summary["multiPortPersistence"] = {"port1": port1, "port2": port2, **persisted}

                # 4) Family-adapted attachment asset verification
                m4_dbg = start_weapon_in_match(page, "primary", "m4a1", {
                    "attachments": {"optic": "iron", "muzzle": "standard", "barrel": "standard", "underbarrel": "none", "laser": "none", "magazine": "standard", "stock": "heavy_precision"},
                }, skip_draw=True)
                scar_dbg = start_weapon_in_match(page, "primary", "scar_h", {
                    "attachments": {"optic": "iron", "muzzle": "standard", "barrel": "standard", "underbarrel": "none", "laser": "none", "magazine": "standard", "stock": "heavy_precision"},
                }, skip_draw=True)
                akm_dbg = start_weapon_in_match(page, "primary", "akm", skip_draw=True)
                p90_dbg = start_weapon_in_match(page, "primary", "p90", skip_draw=True)
                m249_dbg = start_weapon_in_match(page, "primary", "m249", skip_draw=True)
                py_dbg = start_weapon_in_match(page, "secondary", "python357", skip_draw=True)

                assert "att_stock_heavy" in m4_dbg["attachmentAssetIds"] and "att_mag_ar_std" in m4_dbg["attachmentAssetIds"], m4_dbg
                assert "att_stock_scar_heavy" in scar_dbg["attachmentAssetIds"] and "att_mag_scar_762" in scar_dbg["attachmentAssetIds"], scar_dbg
                assert set(m4_dbg["attachmentAssetIds"]) != set(scar_dbg["attachmentAssetIds"])
                assert "att_stock_ak_wood" in akm_dbg["attachmentAssetIds"] and "att_mag_ak_curved" in akm_dbg["attachmentAssetIds"], akm_dbg
                assert "att_mag_p90_top" in p90_dbg["attachmentAssetIds"], p90_dbg
                assert "att_mag_lmg_box" in m249_dbg["attachmentAssetIds"] and "att_stock_lmg_heavy" in m249_dbg["attachmentAssetIds"], m249_dbg
                assert py_dbg["chassisAssetId"] == "weapon_revolver" and not any("mag" in a or "stock" in a for a in py_dbg["attachmentAssetIds"]), py_dbg
                summary["familyAttachments"] = {
                    "m4a1": m4_dbg["attachmentAssetIds"],
                    "scar_h": scar_dbg["attachmentAssetIds"],
                    "akm": akm_dbg["attachmentAssetIds"],
                    "p90": p90_dbg["attachmentAssetIds"],
                    "m249": m249_dbg["attachmentAssetIds"],
                    "python357": py_dbg["attachmentAssetIds"],
                }

                # 5) Representative 10+ weapons: modular GLB + FP arms + ADS + FLIR + cycle timers + KeyI inspect + FP screenshots
                rep_weapons = [
                    ("primary", "m4a1", "iron"),
                    ("primary", "scar_h", "holo"),
                    ("primary", "akm", "reflex"),
                    ("primary", "mp5", "iron"),
                    ("primary", "awp", "thermal"),
                    ("primary", "r870", "iron"),
                    ("primary", "m249", "acog"),
                    ("secondary", "p320", "reflex"),
                    ("secondary", "python357", "iron"),
                    ("melee", "kabar", None),
                    ("melee", "katana", None),
                ]
                for slot_name, wid, optic in rep_weapons:
                    cfg = None
                    if optic is not None:
                        existing = page.evaluate("(id) => window.__ARCH_STRIKE__.getState().weaponConfigs[id] || null", wid)
                        base_atts = (existing or {}).get("attachments") or {"muzzle": "standard", "barrel": "standard", "underbarrel": "none", "laser": "none", "magazine": "standard", "stock": "standard"}
                        base_atts["optic"] = optic
                        cfg = {**(existing or {}), "attachments": base_atts}
                    dbg = start_weapon_in_match(page, slot_name, wid, cfg=cfg, skip_draw=(wid not in ("scar_h", "akm", "r870", "m249", "katana")))
                    assert dbg["isModularGlb"] is True, f"{wid} not modular GLB: {dbg}"
                    assert dbg["hasFpArms"] is True, f"{wid} missing FP arms"
                    assert dbg["armsVisible"] is True, f"{wid} FP arms hidden at hip"
                    summary["weaponsCheck"][wid] = {
                        "family": dbg["weaponFamily"],
                        "chassis": dbg["chassisAssetId"],
                        "motionProfile": dbg["motionProfile"],
                        "isModularGlb": dbg["isModularGlb"],
                        "hasFpArms": dbg["hasFpArms"],
                        "displayName": dbg["weaponDisplayName"],
                    }

                    # Custom rename visible in HUD while holding SCAR-H
                    if wid == "scar_h":
                        hud_data = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()")
                        assert hud_data["weaponName"] == "Mi Bestia" and hud_data["weaponOfficialName"] == "SCAR-H", hud_data
                        page.screenshot(path=str(OUT / "st3_08_fp_scar_h_hip_hud.png"))

                    if wid == "akm":
                        page.screenshot(path=str(OUT / "st3_10_fp_akm_hip.png"))
                    if wid == "r870":
                        page.screenshot(path=str(OUT / "st3_12_fp_r870_hip.png"))

                    # Cycle timer checks on fire (r870 pump, awp bolt, python357 cylinder)
                    if wid in ("r870", "awp", "python357"):
                        page.mouse.move(640, 360)
                        page.mouse.down(button="left")
                        page.wait_for_timeout(140)
                        dbg_fire = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
                        page.mouse.up(button="left")
                        if wid == "r870":
                            assert dbg_fire["pumpCycleTimer"] > 0, f"Expected pumpCycleTimer > 0 on R870: {dbg_fire}"
                            summary["cycleTimers"]["r870_pump"] = dbg_fire["pumpCycleTimer"]
                        elif wid == "awp":
                            assert dbg_fire["boltCycleTimer"] > 0, f"Expected boltCycleTimer > 0 on AWP: {dbg_fire}"
                            summary["cycleTimers"]["awp_bolt"] = dbg_fire["boltCycleTimer"]
                        elif wid == "python357":
                            assert dbg_fire["cylinderAngle"] > 0, f"Expected cylinderAngle > 0 on Python .357: {dbg_fire}"
                            summary["cycleTimers"]["python357_cylinder"] = dbg_fire["cylinderAngle"]
                        wait_frames(page, 2, 100)

                    # KeyI Inspect checks & screenshots
                    if wid in ("scar_h", "m249", "python357", "katana"):
                        page.keyboard.press("KeyI")
                        page.wait_for_timeout(420)
                        dbg_ins = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
                        assert dbg_ins["inspectTimer"] > 0, f"Expected inspectTimer > 0 on {wid}: {dbg_ins}"
                        summary["inspectCheck"][wid] = dbg_ins["inspectTimer"]
                        if wid == "m249":
                            page.screenshot(path=str(OUT / "st3_13_fp_m249_inspect.png"))
                        elif wid == "katana":
                            page.screenshot(path=str(OUT / "st3_15_fp_katana_inspect.png"))
                        # Cancel inspect by pressing KeyR? Better: wait or tap right click briefly then release
                        page.mouse.down(button="right")
                        page.wait_for_timeout(100)
                        page.mouse.up(button="right")
                        wait_frames(page, 1, 80)

                    # ADS alignment check across optics
                    if optic is not None:
                        page.mouse.down(button="right")
                        dbg_ads = wait_for_ads(page, target_blend=0.95)
                        if optic in ("thermal", "scope_6x", "sniper_10x"):
                            assert dbg_ads["vmVisible"] is False and dbg_ads["armsVisible"] is False, f"{wid}/{optic} should hide VM under scope: {dbg_ads}"
                            if optic == "thermal":
                                assert dbg_ads["thermalActive"] is True, f"FLIR not active on {wid}"
                                assert dbg_ads["bots"]["thermalHighlightedMeshes"] > 0, "Expected FLIR-highlighted meshes on AWP"
                                t_a = dbg_ads["bots"].get("sampleAnimTime")
                                wait_frames(page, 2, 120)
                                dbg_ads_b = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
                                t_b = dbg_ads_b["bots"].get("sampleAnimTime")
                                assert t_a is not None and t_b is not None and t_a != t_b, f"FLIR SkinnedMesh anim stalled: {t_a} -> {t_b}"
                            summary["opticsCheck"][f"{wid}_{optic}"] = {"scoped": True, "thermalActive": dbg_ads["thermalActive"]}
                        else:
                            err = dbg_ads["adsAlignErr"]
                            assert dbg_ads["vmVisible"] is True and dbg_ads["armsVisible"] is True, f"{wid}/{optic} VM/arms hidden in ADS: {dbg_ads}"
                            assert abs(err["x"]) < 0.015 and abs(err["y"]) < 0.015, f"{wid}/{optic} ADS misaligned: {err}"
                            summary["opticsCheck"][f"{wid}_{optic}"] = err
                            if wid == "scar_h":
                                page.screenshot(path=str(OUT / "st3_09_fp_scar_h_ads_holo.png"))
                            elif wid == "mp5":
                                page.screenshot(path=str(OUT / "st3_11_fp_mp5_ads_iron.png"))
                            elif wid == "python357":
                                page.screenshot(path=str(OUT / "st3_14_fp_python357_ads.png"))
                        page.mouse.up(button="right")
                        wait_frames(page, 1, 80)

                # Also check scope_6x on SCAR-SSR (scoped 6x optic coverage)
                start_weapon_in_match(page, "primary", "scar_ssr", {
                    "attachments": {"optic": "scope_6x", "muzzle": "standard", "barrel": "standard", "underbarrel": "none", "laser": "none", "magazine": "standard", "stock": "standard"},
                }, skip_draw=True)
                page.mouse.down(button="right")
                dbg_6x = wait_for_ads(page, target_blend=0.95)
                assert dbg_6x["vmVisible"] is False and dbg_6x["armsVisible"] is False
                summary["opticsCheck"]["scar_ssr_scope_6x"] = {"scoped": True}
                page.mouse.up(button="right")

                # 6) Memory stability across 8 weapon categories + 3 match restarts
                cycle_list = [
                    ("primary", "m4a1"), ("primary", "mp5"), ("primary", "awp"), ("primary", "scar_ssr"),
                    ("primary", "r870"), ("primary", "m249"), ("secondary", "python357"), ("melee", "katana"),
                ]
                for slot_name, wid in cycle_list:
                    start_weapon_in_match(page, slot_name, wid, skip_draw=True)

                mem_runs = []
                for i in range(3):
                    page.evaluate("""() => {
                        const st = window.__ARCH_STRIKE__.getState();
                        st.selectedMap = 'dust_arena';
                        st.selectedMode = 'tdm';
                        st.settings.botCount = 10;
                        window.__ARCH_STRIKE__.startMatch();
                    }""")
                    wait_frames(page, 2, 120)
                    ps = page.evaluate("() => window.__ARCH_STRIKE__.getPerfStats()")
                    mem_runs.append({
                        "restart": i + 1,
                        "geometries": ps["geometries"],
                        "textures": ps["textures"],
                        "estVramMB": ps["estVramMB"],
                    })
                    print(flush=True, *[f"MEM RESTART {i + 1}:", mem_runs[-1]])

                geos = [m["geometries"] for m in mem_runs]
                drift_geo = geos[-1] - geos[0]
                geo_span = max(geos) - min(geos)
                drift_tex = mem_runs[-1]["textures"] - mem_runs[0]["textures"]
                drift_vram = round(mem_runs[-1]["estVramMB"] - mem_runs[0]["estVramMB"], 3)
                assert abs(drift_geo) <= 2 and geo_span <= 3, f"Geometry leak: drift={drift_geo}, span={geo_span}, runs={mem_runs}"
                assert drift_tex == 0, f"Texture leak: {drift_tex}, runs={mem_runs}"
                assert abs(drift_vram) <= 0.05, f"VRAM drift: {drift_vram}, runs={mem_runs}"
                summary["memoryRestarts"] = mem_runs
                ctx2.close()
                browser.close()
        finally:
            if srv1 is not None:
                srv1.stop()
            if srv2 is not None:
                srv2.stop()
            if prev_xdg is None:
                os.environ.pop("XDG_DATA_HOME", None)
            else:
                os.environ["XDG_DATA_HOME"] = prev_xdg

    summary["pageErrors"] = page_errors
    summary["consoleErrors"] = console_errors
    (OUT / "st3_verification_summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print("SUMMARY WRITTEN TO:", OUT / "st3_verification_summary.json")
    assert len(page_errors) == 0, f"Page errors found: {page_errors}"
    assert len(console_errors) == 0, f"Console errors found: {console_errors}"
    print("STAGE 3 VERIFICATION PASSED 100%!")


if __name__ == "__main__":
    main()
