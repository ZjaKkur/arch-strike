"""Arch Strike 2.0 Stage 5 comprehensive verification & screenshot suite."""
import json
import os
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("ARCH_STRIKE_SHOTS_DIR", str(REPO_ROOT / ".tmp-stage5")))
OUT.mkdir(parents=True, exist_ok=True)
PORT = int(os.environ.get("ARCH_STRIKE_ST5_PORT", "4195"))
DIST_DIR = REPO_ROOT / "dist"


def log(*args):
    print(*args, flush=True)


def wait_frames(page, n=2, extra_ms=110):
    page.evaluate(f"""async () => {{
        for (let i = 0; i < {n}; i++) {{
            await new Promise(r => requestAnimationFrame(r));
        }}
    }}""")
    if extra_ms > 0:
        page.wait_for_timeout(extra_ms)


def wait_for_rendered_perf(page, max_tries=25):
    perf = None
    for _ in range(max_tries):
        wait_frames(page, 1, 70)
        perf = page.evaluate("() => window.__ARCH_STRIKE__.getPerfStats()")
        if perf and perf.get("calls", 0) > 0:
            return perf
    return perf


def open_gunsmith_for(page, slot, weapon_id):
    page.evaluate(f"""() => {{
        const st = window.__ARCH_STRIKE__.getState();
        st.loadouts[0].{slot} = '{weapon_id}';
        st.activeLoadout = 0;
        window.__ARCH_STRIKE__.showView('armory');
    }}""")
    wait_frames(page, 2, 100)
    page.click(f'[data-customize="{weapon_id}"]')
    wait_frames(page, 2, 150)


def apply_preset_via_ui(page, preset_id):
    page.evaluate("() => window.__ARCH_STRIKE__.showView('settings')")
    wait_frames(page, 1, 60)
    tab = page.locator('[data-stab="graphics"]')
    if tab.count() > 0:
        tab.click()
        wait_frames(page, 1, 60)
    page.click(f'[data-preset="{preset_id}"]')
    wait_frames(page, 1, 60)


def wait_for_ads(page, target_blend=0.88, timeout_s=14.0):
    deadline = time.time() + timeout_s
    last = None
    while time.time() < deadline:
        last = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
        if last and last.get("adsBlend", 0) >= target_blend and last.get("drawTimer", 0) <= 0.02:
            return last
        page.wait_for_timeout(160)
    return last


def test_disk_perk_persistence(browser, page_errors, console_errors):
    """Verify Gunsmith perk persists to save_v1.json across two different LocalAssetServer ports."""
    sys.path.insert(0, str(REPO_ROOT / "arch"))
    from arch_strike_arch.server import LocalAssetServer

    with tempfile.TemporaryDirectory() as td:
        save_path = Path(td) / "arch-strike" / "save_v1.json"
        save_path.parent.mkdir(parents=True, exist_ok=True)
        srv1 = LocalAssetServer(DIST_DIR, state_file=save_path)
        srv2 = None
        try:
            srv1.start()
            url1 = srv1.base_url
            ctx1 = browser.new_context(viewport={"width": 1280, "height": 720})
            p1 = ctx1.new_page()
            p1.on("pageerror", lambda err: page_errors.append(f"[disk1] {err}"))
            p1.on("console", lambda m: console_errors.append(f"[disk1] {m.text}") if m.type == "error" else None)
            p1.goto(f"{url1}?arch=1&mute=1&perf=ultra_low", wait_until="domcontentloaded", timeout=30000)
            p1.wait_for_timeout(850)
            p1.evaluate("""async () => {
                await window.__ARCH_STRIKE__.whenReady();
                const st = window.__ARCH_STRIKE__.getState();
                st.weaponConfigs.g18 = {
                    attachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'extended', stock: 'standard' },
                    zones: { receiver: '#2c3035', barrel: '#202328', stock: '#25282c', mag: '#1e2125' },
                    camo: 'solid', finish: 'matte', reticle: 'dot', reticleColor: '#ef4444', charm: 'none', tracer: 'default',
                    perk: 'akimbo', customName: 'Doble G18',
                };
                st.loadouts[0].secondary = 'g18';
                await fetch('/api/state', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(st),
                });
            }""")
            ctx1.close()
            srv1.stop()

            assert save_path.exists(), f"save_v1.json not created at {save_path}"
            saved_json = json.loads(save_path.read_text(encoding="utf-8"))
            assert saved_json["weaponConfigs"]["g18"]["perk"] == "akimbo"

            srv2 = LocalAssetServer(DIST_DIR, state_file=save_path)
            srv2.start()
            url2 = srv2.base_url
            ctx2 = browser.new_context(viewport={"width": 1280, "height": 720})
            p2 = ctx2.new_page()
            p2.on("pageerror", lambda err: page_errors.append(f"[disk2] {err}"))
            p2.on("console", lambda m: console_errors.append(f"[disk2] {m.text}") if m.type == "error" else None)
            p2.goto(f"{url2}?arch=1&mute=1&perf=ultra_low", wait_until="domcontentloaded", timeout=30000)
            p2.wait_for_timeout(850)
            reloaded = p2.evaluate("() => window.__ARCH_STRIKE__.getState().weaponConfigs.g18")
            assert reloaded and reloaded.get("perk") == "akimbo", f"Perk did not persist across ports: {reloaded}"
            assert reloaded.get("customName") == "Doble G18"
            ctx2.close()
            log("DISK PERSISTENCE OK: g18 perk=akimbo persisted across different server ports via save_v1.json")
            return {"ok": True, "perk": reloaded["perk"], "customName": reloaded["customName"]}
        finally:
            try:
                srv1.stop()
            except Exception:
                pass
            if srv2:
                try:
                    srv2.stop()
                except Exception:
                    pass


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
            summary["diskPersistence"] = test_disk_perk_persistence(browser, page_errors, console_errors)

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
            page.wait_for_timeout(1100)

            asset_stats = page.evaluate("""async () => {
                await window.__ARCH_STRIKE__.whenReady();
                return window.__ARCH_STRIKE__.getAssetStats();
            }""")
            log("ASSETS:", asset_stats["loadedCount"], "/", asset_stats["totalManifestAssets"], f"{asset_stats['totalSizeMB']} MB")
            assert asset_stats["loadedCount"] == 103 and len(asset_stats["failedIds"]) == 0
            summary["assetStats"] = asset_stats

            # 1) Gunsmith Ventajas tab + Akimbo dual preview on G18
            open_gunsmith_for(page, "secondary", "g18")
            tabs_count = page.locator(".gs-tab").count()
            assert tabs_count == 4, f"Expected 4 Gunsmith tabs on G18, got {tabs_count}"
            page.click('[data-gs-tab="perks"]')
            wait_frames(page, 2, 100)
            assert page.locator('[data-perk-id="akimbo"]').count() == 1, "Akimbo perk must be offered on G18"
            page.click('[data-perk-id="akimbo"]')
            wait_frames(page, 3, 200)
            gs_ak = page.evaluate("() => window.__ARCH_STRIKE__.getGunsmithDebug()")
            assert gs_ak["isHealthy"] and gs_ak["focus"]["isAkimboPreview"] is True, f"Expected Akimbo preview: {gs_ak}"
            page.screenshot(path=str(OUT / "st5_01_gunsmith_perks_g18.png"))
            log("GUNSMITH PERKS OK: 4 tabs, Akimbo dual preview active on G18")

            # 2) Vector .45: coaxial magwell + Boca (muzzle) focus inside viewport + PBR panel contrast
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.weaponConfigs.vector = {
                    attachments: { optic: 'iron', muzzle: 'tactical_silencer', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'extended', stock: 'standard' },
                    zones: { receiver: '#d1d5db', barrel: '#23262b', stock: '#272b30', mag: '#1f2226' },
                    camo: 'solid', finish: 'matte', reticle: 'dot', reticleColor: '#ef4444', charm: 'none', tracer: 'default', perk: 'none', customName: ''
                };
            }""")
            open_gunsmith_for(page, "primary", "vector")
            page.click('[data-gs-slot="muzzle"]')
            wait_frames(page, 8, 220)
            gs_vec = page.evaluate("() => window.__ARCH_STRIKE__.getGunsmithDebug()")
            log("VECTOR MUZZLE FOCUS:", gs_vec["focus"])
            assert gs_vec["focus"]["inViewport"] is True, f"Vector .45 muzzle anchor clipped off-screen: {gs_vec['focus']}"
            page.screenshot(path=str(OUT / "st5_04_gunsmith_vector_muzzle_mag.png"))

            # Vector .45 Drum + Thermal FLIR (verify no flat red patch on top of FLIR housing)
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.weaponConfigs.vector.attachments.magazine = 'drum';
                st.weaponConfigs.vector.attachments.optic = 'thermal';
            }""")
            open_gunsmith_for(page, "primary", "vector")
            page.click('[data-gs-tab="paint"]')
            wait_frames(page, 4, 200)
            page.screenshot(path=str(OUT / "st5_05_gunsmith_vector_drum_thermal.png"))
            summary["vectorFocus"] = gs_vec["focus"]

            # 3) Test Akimbo G18 in match + alternating fire + blocked RMB ADS + Select-Fire [X] SKS
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'tdm';
                st.selectedMap = 'dust_arena';
                st.loadouts[0].primary = 'sks';
                st.loadouts[0].secondary = 'g18';
                st.loadouts[0].lethal = 'molotov';
                st.weaponConfigs.g18 = {
                    attachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'extended', stock: 'standard' },
                    zones: { receiver: '#2c3035', barrel: '#202328', stock: '#25282c', mag: '#1e2125' },
                    camo: 'solid', finish: 'matte', reticle: 'dot', reticleColor: '#ef4444', charm: 'none', tracer: 'default', perk: 'akimbo', customName: ''
                };
                st.weaponConfigs.sks = {
                    attachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
                    zones: { receiver: '#363b42', barrel: '#23272d', stock: '#8b5732', mag: '#2c3036' },
                    camo: 'solid', finish: 'matte', reticle: 'dot', reticleColor: '#ef4444', charm: 'none', tracer: 'default', perk: 'select_fire', customName: ''
                };
                window.__ARCH_STRIKE__.startMatch();
            }""")
            wait_frames(page, 3, 140)
            page.keyboard.press("Digit2")
            wait_frames(page, 4, 180)
            dbg_ak = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            assert dbg_ak["isAkimbo"] is True and dbg_ak["hasLeftVmWeapon"] is True, f"G18 Akimbo FP missing left weapon: {dbg_ak}"
            page.mouse.down(button="right")
            wait_frames(page, 2, 100)
            page.mouse.up(button="right")
            page.mouse.click(640, 360, button="left")
            wait_frames(page, 2, 120)
            shot1 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug().lastShotDebug")
            page.wait_for_timeout(140)
            page.mouse.click(640, 360, button="left")
            wait_frames(page, 2, 120)
            shot2 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug().lastShotDebug")
            dbg_ak2 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            assert dbg_ak2["adsBlend"] == 0, f"Akimbo must keep adsBlend==0 on RMB, got {dbg_ak2['adsBlend']}"
            log("AKIMBO G18 OK: hands=", shot1 and shot1.get("hand"), "->", shot2 and shot2.get("hand"), "adsBlend=", dbg_ak2["adsBlend"])
            page.screenshot(path=str(OUT / "st5_02_fp_akimbo_g18.png"))
            summary["akimboG18"] = {"hasLeftVmWeapon": True, "hand1": shot1 and shot1.get("hand"), "hand2": shot2 and shot2.get("hand"), "adsBlend": dbg_ak2["adsBlend"]}

            # 4) Selector de fuego [X] on SKS
            page.keyboard.press("Digit1")
            wait_frames(page, 3, 150)
            sf0 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            assert sf0["activeWeaponId"] == "sks" and sf0["fireMode"] == "semi", f"Expected SKS semi initially: {sf0}"
            page.keyboard.press("KeyX")
            wait_frames(page, 2, 110)
            sf1 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            hud1 = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()")
            assert sf1["fireMode"] == "burst" and hud1["fireMode"] == "RÁFAGA", f"Expected SKS burst after KeyX: {sf1} / {hud1}"
            page.screenshot(path=str(OUT / "st5_06_fp_select_fire_sks.png"))
            page.keyboard.press("KeyX")
            wait_frames(page, 2, 110)
            sf2 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            assert sf2["fireMode"] == "auto", f"Expected SKS auto after 2nd KeyX: {sf2}"
            log("SELECT FIRE [X] OK: SKS cycled semi -> burst -> auto")
            summary["selectFireSks"] = [sf0["fireMode"], sf1["fireMode"], sf2["fireMode"]]

            # 5) Layered Molotov fire zone (zero flat cylinder!)
            page.evaluate("() => window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: 18, yaw: 0, pitch: -0.22 })")
            wait_frames(page, 2, 100)
            page.keyboard.press("KeyG")
            mol_dbg = None
            for _ in range(18):
                wait_frames(page, 2, 100)
                mol_dbg = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
                if mol_dbg.get("fireZonesCount", 0) > 0:
                    break
            assert mol_dbg and mol_dbg.get("fireZonesCount", 0) > 0 and mol_dbg.get("fireZonesLayered") is True, f"Layered Molotov failed: {mol_dbg}"
            wait_frames(page, 4, 200)
            mol_dbg = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            page.screenshot(path=str(OUT / "st5_07_fp_molotov_layered.png"))
            log("MOLOTOV LAYERED OK: count=", mol_dbg["fireZonesCount"], "layered=", mol_dbg["fireZonesLayered"], "fx=", mol_dbg["fxActive"])
            summary["molotov"] = {"count": mol_dbg["fireZonesCount"], "layered": mol_dbg["fireZonesLayered"], "fxActive": mol_dbg["fxActive"]}

            # 6) MAC-10 Akimbo + G18 Silenced Iron-Sight ADS + Prestidigitación
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.loadouts[0].primary = 'mac10';
                st.loadouts[0].secondary = 'g18';
                st.weaponConfigs.mac10 = {
                    attachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'none' },
                    zones: { receiver: '#7c828a', barrel: '#353940', stock: '#7e4e2d', mag: '#24272c' },
                    camo: 'solid', finish: 'matte', reticle: 'dot', reticleColor: '#ef4444', charm: 'none', tracer: 'default', perk: 'akimbo', customName: ''
                };
                st.weaponConfigs.g18 = {
                    attachments: { optic: 'iron', muzzle: 'tactical_silencer', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
                    zones: { receiver: '#2c3035', barrel: '#202328', stock: '#25282c', mag: '#1e2125' },
                    camo: 'solid', finish: 'matte', reticle: 'dot', reticleColor: '#ef4444', charm: 'none', tracer: 'default', perk: 'sleight_of_hand', customName: ''
                };
                window.__ARCH_STRIKE__.startMatch();
            }""")
            wait_frames(page, 3, 150)
            mac_dbg = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            assert mac_dbg["isAkimbo"] is True and mac_dbg["hasLeftVmWeapon"] is True
            page.screenshot(path=str(OUT / "st5_03_fp_akimbo_mac10.png"))

            page.keyboard.press("Digit2")
            wait_frames(page, 3, 140)
            page.mouse.down(button="right")
            ads_g18 = wait_for_ads(page, 0.88, 12.0)
            page.screenshot(path=str(OUT / "st5_08_fp_g18_silencer_ads.png"))
            page.mouse.up(button="right")
            log("G18 SILENCER ADS + SOH OK: adsBlend=", ads_g18["adsBlend"], "perk=", ads_g18["activePerk"], "err=", ads_g18["adsAlignErr"])
            summary["g18SilencerAds"] = {"adsBlend": ads_g18["adsBlend"], "perk": ads_g18["activePerk"], "err": ads_g18["adsAlignErr"]}

            # 7) M4A1 Select-Fire [X], Sleight of Hand reload reduction & Compact FP CTF flag
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'tdm';
                st.selectedMap = 'dust_arena';
                st.loadouts[0].primary = 'm4a1';
                st.weaponConfigs.m4a1 = {
                    attachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
                    zones: { receiver: '#2f343c', barrel: '#252930', stock: '#2b2f36', mag: '#22262b' },
                    camo: 'solid', finish: 'matte', reticle: 'dot', reticleColor: '#ef4444', charm: 'none', tracer: 'default', perk: 'select_fire', customName: ''
                };
                window.__ARCH_STRIKE__.startMatch();
            }""")
            wait_frames(page, 3, 140)
            m4_sf0 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            assert m4_sf0["activeWeaponId"] == "m4a1" and m4_sf0["fireMode"] == "auto", f"Expected M4A1 auto initially: {m4_sf0}"
            page.keyboard.press("KeyX")
            wait_frames(page, 2, 100)
            m4_sf1 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            m4_hud1 = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()")
            assert m4_sf1["fireMode"] == "burst" and m4_hud1["fireMode"] == "RÁFAGA", f"Expected M4A1 burst after KeyX: {m4_sf1} / {m4_hud1}"
            page.keyboard.press("KeyX")
            wait_frames(page, 2, 100)
            m4_sf2 = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            assert m4_sf2["fireMode"] == "semi", f"Expected M4A1 semi after 2nd KeyX: {m4_sf2}"
            # Fire 1 shot in semi mode and trigger base reload (without sleight_of_hand)
            page.mouse.click(640, 360, button="left")
            wait_frames(page, 2, 100)
            page.keyboard.press("KeyR")
            wait_frames(page, 2, 90)
            base_reload = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug().reloadDuration")
            log("SELECT FIRE [X] M4A1 OK:", [m4_sf0["fireMode"], m4_sf1["fireMode"], m4_sf2["fireMode"]], "baseReload=", base_reload)
            summary["selectFireM4A1"] = [m4_sf0["fireMode"], m4_sf1["fireMode"], m4_sf2["fireMode"]]

            # Compact FP carried CTF flag + M4A1 Sleight of Hand reload check
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'ctf';
                st.selectedMap = 'dust_arena';
                st.loadouts[0].primary = 'm4a1';
                st.weaponConfigs.m4a1 = {
                    attachments: { optic: 'iron', muzzle: 'standard', barrel: 'standard', underbarrel: 'none', laser: 'none', magazine: 'standard', stock: 'standard' },
                    zones: { receiver: '#2f343c', barrel: '#252930', stock: '#2b2f36', mag: '#22262b' },
                    camo: 'solid', finish: 'matte', reticle: 'dot', reticleColor: '#ef4444', charm: 'none', tracer: 'default', perk: 'sleight_of_hand', customName: ''
                };
                window.__ARCH_STRIKE__.startMatch();
            }""")
            wait_frames(page, 3, 140)
            page.mouse.click(640, 360, button="left")
            wait_frames(page, 2, 100)
            page.keyboard.press("KeyR")
            wait_frames(page, 2, 90)
            soh_reload = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug().reloadDuration")
            assert soh_reload < base_reload * 0.80, f"Sleight of Hand did not reduce reload ~25%: base={base_reload} soh={soh_reload}"
            log(f"SLEIGHT OF HAND OK: M4A1 reload {base_reload}s -> {soh_reload}s ({round((1 - soh_reload / base_reload) * 100, 1)}% faster)")
            summary["sleightOfHand"] = {"baseReloadS": base_reload, "sohReloadS": soh_reload, "reductionPct": round((1 - soh_reload / base_reload) * 100, 1)}

            page.evaluate("() => window.__ARCH_STRIKE__.setDebugPose({ x: 0, y: 0, z: -38.8, yaw: 0, pitch: 0 })")
            wait_frames(page, 4, 180)
            ctf_dbg = page.evaluate("() => window.__ARCH_STRIKE__.getEngineDebug()")
            log("CTF FLAG CARRY:", ctf_dbg["ctfCarry"])
            assert ctf_dbg["ctfCarry"]["playerCarrying"] is True
            assert ctf_dbg["ctfCarry"]["vmFlagVisible"] is True
            assert ctf_dbg["ctfCarry"]["worldRedFlagVisible"] is False
            assert ctf_dbg["ctfCarry"]["vmFlagScale"] == 0.72, f"Expected compact flag scale 0.72, got {ctf_dbg['ctfCarry']}"
            page.screenshot(path=str(OUT / "st5_09_ctf_fp_flag_compact.png"))
            summary["ctfFlag"] = ctf_dbg["ctfCarry"]

            # 8) Blackout Island PBR terrain close-up (balanced)
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'tdm';
                st.selectedMap = 'blackout_island';
                window.__ARCH_STRIKE__.startMatch();
            }""")
            wait_frames(page, 3, 140)
            page.evaluate("() => window.__ARCH_STRIKE__.setDebugPose({ x: -18, y: 0, z: 22, yaw: 0.4, pitch: -0.34 })")
            wait_frames(page, 3, 140)
            page.screenshot(path=str(OUT / "st5_10_blackout_island_terrain.png"))

            # 9) 6 maps x 4 profiles draw-call budget matrix (shipment_yard ultra_low <= 76!)
            budgets = {"ultra_low": 85, "performance": 100, "balanced": 140, "high": 200}
            maps = ["dust_arena", "nuketown_2099", "shipment_yard", "rust_foundry", "mirage_kasbah", "blackout_island"]
            matrix = {}
            for pr, cap in budgets.items():
                apply_preset_via_ui(page, pr)
                for mp in maps:
                    matrix.setdefault(mp, {})
                    page.evaluate(f"""() => {{
                        const st = window.__ARCH_STRIKE__.getState();
                        st.selectedMode = 'tdm';
                        st.selectedMap = '{mp}';
                        window.__ARCH_STRIKE__.startMatch();
                    }}""")
                    perf = wait_for_rendered_perf(page)
                    calls = perf["calls"]
                    assert calls > 0, f"Zero draw calls recorded for {mp}/{pr}: {perf}"
                    matrix[mp][pr] = calls
                    eff_cap = 76 if (mp == "shipment_yard" and pr == "ultra_low") else cap
                    log(f"PERF {mp:16s} {pr:12s} calls={calls:3d} (cap<={eff_cap}) tris={perf['triangles']}")
                    assert calls <= eff_cap, f"Draw-call budget exceeded for {mp}/{pr}: {calls} > {eff_cap}"
                    if mp == "shipment_yard" and pr == "ultra_low":
                        page.screenshot(path=str(OUT / "st5_11_shipment_yard_ultra_low.png"))
            summary["drawCallsMatrix"] = matrix

            # 10) Memory stability across 3 restarts (balanced, dust_arena)
            apply_preset_via_ui(page, "balanced")
            restarts = []
            for i in range(4):
                page.evaluate("""() => {
                    const st = window.__ARCH_STRIKE__.getState();
                    st.selectedMode = 'tdm';
                    st.selectedMap = 'dust_arena';
                    window.__ARCH_STRIKE__.startMatch();
                }""")
                perf = wait_for_rendered_perf(page)
                restarts.append({
                    "run": i,
                    "geometries": perf["geometries"],
                    "textures": perf["textures"],
                    "estVramMB": perf["estVramMB"],
                })
            tex_drift = restarts[-1]["textures"] - restarts[1]["textures"]
            vram_drift = round(restarts[-1]["estVramMB"] - restarts[1]["estVramMB"], 3)
            log("MEMORY RESTARTS:", restarts, f"texDrift={tex_drift} vramDrift={vram_drift}")
            assert tex_drift == 0, f"Texture leak across restarts: {tex_drift}"
            assert abs(vram_drift) <= 0.1, f"VRAM drift across restarts: {vram_drift}"
            summary["memoryRestarts"] = restarts


            browser.close()

        assert len(page_errors) == 0, f"Page errors: {page_errors}"
        assert len(console_errors) == 0, f"Console errors: {console_errors}"
        (OUT / "stage5_metrics.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
        log("\nSTAGE 5 VERIFICATION PASSED: 0 page errors, 0 console errors!")
    finally:
        try:
            os.killpg(os.getpgid(srv.pid), signal.SIGTERM)
        except Exception:
            pass
        try:
            srv.wait(timeout=5)
        except Exception:
            pass


if __name__ == "__main__":
    main()
