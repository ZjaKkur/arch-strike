import os
import signal
import subprocess
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("ARCH_STRIKE_SHOTS_DIR", str(REPO_ROOT / ".tmp-verify")))
OUT.mkdir(parents=True, exist_ok=True)


def main():
    srv = subprocess.Popen(
        ["npm", "run", "preview", "--", "--host", "127.0.0.1", "--port", "4188"],
        cwd=str(REPO_ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    time.sleep(2.4)
    page_errors = []
    console_errors = []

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

            page.goto("http://127.0.0.1:4188/", wait_until="domcontentloaded", timeout=30000)
            page.wait_for_timeout(1600)

            # 1) Lobby: verify branding, 7 modes & 6 maps & Zombies bot selector
            assert "Arch Strike Version 1" in page.title()
            modes_count = page.locator(".mode-card").count()
            maps_count = page.locator(".map-card").count()
            print(f"LOBBY modes={modes_count} maps={maps_count}")
            assert modes_count == 7, f"Expected 7 modes, got {modes_count}"
            assert maps_count == 6, f"Expected 6 maps, got {maps_count}"
            page.click('.mode-card[data-mode="zombies"]')
            page.wait_for_timeout(300)
            assert page.locator(".zombie-bots-box").count() == 1
            page.screenshot(path=str(OUT / "01_lobby.png"))

            # Reset mode to TDM for match 1
            page.click('.mode-card[data-mode="tdm"]')
            page.wait_for_timeout(200)

            # 2) Armory: check primary count, secondary count, melee
            page.click('.nav-btn[data-view="armory"]')
            page.wait_for_timeout(1500)
            prim_count = page.locator(".w-card").count()
            print(f"ARMORY primary_cards={prim_count}")
            assert prim_count >= 30, f"Expected >= 30 primary weapons, got {prim_count}"
            page.screenshot(path=str(OUT / "02_armory.png"))

            page.click('.slot-box[data-slot="secondary"]')
            page.wait_for_timeout(700)
            sec_count = page.locator(".w-card").count()
            print(f"ARMORY secondary_cards={sec_count}")
            assert sec_count >= 8

            page.click('.slot-box[data-slot="melee"]')
            page.wait_for_timeout(600)
            assert page.locator(".w-card").count() == 6

            # 3) Open Gunsmith 3D, apply optic/muzzle/mag/laser/camo
            page.click('.slot-box[data-slot="primary"]')
            page.wait_for_timeout(400)
            page.click('.slot-box[data-slot="primary"] [data-customize]')
            page.wait_for_timeout(1500)

            page.click('[data-att-id="acog"]')
            page.wait_for_timeout(300)
            page.click('[data-gs-slot="muzzle"]')
            page.wait_for_timeout(250)
            page.click('[data-att-id="monolithic_silencer"]')
            page.wait_for_timeout(250)
            page.click('[data-gs-slot="magazine"]')
            page.wait_for_timeout(250)
            page.click('[data-att-id="drum"]')
            page.wait_for_timeout(250)
            page.click('[data-gs-slot="laser"]')
            page.wait_for_timeout(250)
            page.click('[data-att-id="green_5mw"]')
            page.wait_for_timeout(300)
            page.click('[data-gs-tab="paint"]')
            page.wait_for_timeout(250)
            page.click('[data-camo="dark_matter"]')
            page.wait_for_timeout(700)
            page.screenshot(path=str(OUT / "03_gunsmith.png"))

            # 4) Settings: inspect HUD theme selector & 5 graphics presets
            page.click('.nav-btn[data-view="settings"]')
            page.wait_for_timeout(400)
            assert page.locator("[data-hud-theme]").count() == 4
            page.screenshot(path=str(OUT / "04_settings_hud.png"))
            page.click('[data-stab="graphics"]')
            page.wait_for_timeout(350)
            presets_count = page.locator("[data-preset]").count()
            print(f"SETTINGS graphics_presets={presets_count}")
            assert presets_count == 5, f"Expected 5 graphics presets, got {presets_count}"
            assert page.locator(".hw-probe-banner").count() == 1
            page.screenshot(path=str(OUT / "04b_settings_graphics.png"))

            # 5) Gameplay test 1: TDM on Dust Arena with CoD HUD
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'tdm';
                st.selectedMap = 'dust_arena';
                st.settings.hudTheme = 'cod';
                window.__ARCH_STRIKE__.startMatch();
            }""")
            page.wait_for_timeout(1600)
            h1 = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()")
            mag_before = h1["mag"]
            page.keyboard.down("KeyW")
            page.wait_for_timeout(400)
            page.keyboard.up("KeyW")
            page.mouse.move(640, 360)
            page.mouse.click(640, 360)
            page.wait_for_timeout(250)
            page.mouse.click(640, 360)
            page.wait_for_timeout(300)
            h2 = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()")
            perf_stats = page.evaluate("() => window.__ARCH_STRIKE__.getPerfStats(true)")
            hw_info = page.evaluate("() => window.__ARCH_STRIKE__.getHardwareInfo()")
            print(f"GAMEPLAY TDM CoD: mag {mag_before} -> {h2['mag']}, bots={len(h2['bots'])}, fps={h2['fps']}, calls={perf_stats['calls']}, tris={perf_stats['triangles']}, estVramMB={perf_stats['estVramMB']}")
            assert h2["mag"] < mag_before, f"Expected ammo drop: {mag_before} -> {h2['mag']}"
            assert perf_stats is not None and perf_stats["calls"] > 0, f"Expected calls > 0: {perf_stats}"
            assert perf_stats["triangles"] > 0, f"Expected triangles > 0: {perf_stats}"
            assert perf_stats["estVramIsEstimate"] is True
            assert perf_stats["geometries"] > 0
            assert hw_info["available"] is True
            page.screenshot(path=str(OUT / "05_game_tdm_cod.png"))

            # Test switch to secondary & back
            page.keyboard.press("Digit2")
            page.wait_for_timeout(250)
            assert page.evaluate("() => window.__ARCH_STRIKE__.getHudData().weaponSlot") == "secondary"
            page.keyboard.press("Digit1")
            page.wait_for_timeout(250)

            # 6) Gameplay test 2: Zombies w/ 2 support bots on Nuketown 2099 with GTA V HUD
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'zombies';
                st.selectedMap = 'nuketown_2099';
                st.zombieBots = 2;
                st.settings.hudTheme = 'gta5';
                window.__ARCH_STRIKE__.startMatch();
            }""")
            page.wait_for_timeout(1600)
            assert page.locator(".gta5-radar-wrap").count() == 1
            page.screenshot(path=str(OUT / "06_game_zombies_gta5.png"))

            # 7) Gameplay test 3: Battle Royale on Blackout Island with GTA IV HUD (verify non-overlapping spawns)
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'battle_royale';
                st.selectedMap = 'blackout_island';
                st.settings.hudTheme = 'gta4';
                window.__ARCH_STRIKE__.startMatch();
            }""")
            page.wait_for_timeout(1600)
            assert page.locator(".gta4-radar-wrap").count() == 1
            h_br = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()")
            print(f"GAMEPLAY BR GTA4: alive={h_br['brAlive']} stormR={h_br['stormRadius']:.1f}")
            for b in h_br["bots"]:
                dist = ((b["x"] - h_br["pos"]["x"]) ** 2 + (b["z"] - h_br["pos"]["z"]) ** 2) ** 0.5
                assert dist > 2.0, f"BR bot spawned on top of player! dist={dist}"
            page.screenshot(path=str(OUT / "07_game_br_gta4.png"))

            # 8) Verify Krunker HUD live switch + CTF flags HUD state
            page.evaluate("""() => {
                const st = window.__ARCH_STRIKE__.getState();
                st.selectedMode = 'ctf';
                st.selectedMap = 'mirage_kasbah';
                st.settings.hudTheme = 'krunker';
                window.__ARCH_STRIKE__.startMatch();
            }""")
            page.wait_for_timeout(1000)
            assert page.locator(".kr-bottom-center").count() == 1
            h_ctf = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()")
            assert h_ctf["flags"] is not None and "blue" in h_ctf["flags"] and "red" in h_ctf["flags"]
            print(f"GAMEPLAY CTF Krunker: flags={h_ctf['flags']}")
            page.screenshot(path=str(OUT / "08_game_ctf_krunker.png"))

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

    print("PAGE ERRORS:", page_errors)
    print("CONSOLE ERRORS:", console_errors)
    assert len(page_errors) == 0, f"Page errors found: {page_errors}"
    assert len(console_errors) == 0, f"Console errors found: {console_errors}"
    print("ALL PLAYWRIGHT E2E CHECKS PASSED!")


if __name__ == "__main__":
    main()
