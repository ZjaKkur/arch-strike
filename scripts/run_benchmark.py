"""Reproducible multi-preset benchmark & Stage 1 visual capture script using Playwright + SwiftShader."""
import json
import os
import signal
import subprocess
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("ARCH_STRIKE_SHOTS_DIR", str(REPO_ROOT / ".tmp-bench")))
OUT.mkdir(parents=True, exist_ok=True)
PORT = int(os.environ.get("ARCH_STRIKE_BENCH_PORT", "4189"))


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
    results = {}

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
            page.goto(base_url, wait_until="domcontentloaded", timeout=30000)
            page.wait_for_timeout(1400)

            # 1) Lobby
            page.screenshot(path=str(OUT / "stage1_01_lobby.png"))

            # 2) Gunsmith 3D (overview M4A1 — verify framing not clipped behind left panel)
            page.click('.nav-btn[data-view="armory"]')
            page.wait_for_timeout(1000)
            page.click('.slot-box[data-slot="primary"] [data-customize]')
            page.wait_for_timeout(1600)
            page.screenshot(path=str(OUT / "stage1_02_gunsmith.png"))

            # 3) Settings Graphics tab
            page.click('.nav-btn[data-view="settings"]')
            page.wait_for_timeout(400)
            page.click('[data-stab="graphics"]')
            page.wait_for_timeout(500)
            page.screenshot(path=str(OUT / "stage1_03_settings_graphics.png"))

            # 4) Run reproducible benchmark on ultra_low, performance, balanced, high (Dust Arena, TDM, 10 bots)
            for preset in ("ultra_low", "performance", "balanced", "high"):
                print(f"Running benchmark: {preset}...")
                page.goto(
                    f"{base_url}?reset=1&perf={preset}&mode=tdm&map=dust_arena&hud=cod&mute=1&quickplay=1",
                    wait_until="domcontentloaded",
                    timeout=30000,
                )
                page.wait_for_timeout(900)
                if preset == "balanced":
                    page.screenshot(path=str(OUT / "stage1_04_dust_arena_exterior.png"))
                report = page.evaluate(
                    """async (p) => {
                        return await window.__ARCH_STRIKE__.runBenchmark({
                            warmupSec: 1.5,
                            sampleSec: 3.5,
                            label: `stage1-${p}`,
                        });
                    }""",
                    preset,
                )
                assert report is not None, f"Benchmark returned None for {preset}"
                results[preset] = report
                m = report["metrics"]
                mem = report["memory"]
                print(
                    f"  {preset}: fpsAvg={m['fpsAvg']} p95Low={m['fpsP95Low']} 1%Low={m['fps1Low']} "
                    f"ftAvg={m['frameTimeAvgMs']}ms calls={m['drawCallsAvg']} tris={m['trianglesAvg']} "
                    f"geos={mem['geometries']} tex={mem['textures']} jsHeap={mem['jsHeapMB']}MB estVram={mem['estVramMB']}MB"
                )

            # 5) Nuketown 2099 interior screenshot (verify mapId & illuminated house ceiling)
            page.goto(
                f"{base_url}?reset=1&perf=balanced&mode=zombies&map=nuketown_2099&hud=gta5&zbots=2&mute=1&quickplay=1",
                wait_until="domcontentloaded",
                timeout=30000,
            )
            page.wait_for_timeout(1400)
            cur_map = page.evaluate("() => window.__ARCH_STRIKE__.getHudData()?.mapDef?.id")
            print(f"NUKETOWN check cur_map={cur_map}")
            assert cur_map == "nuketown_2099", f"Expected nuketown_2099, got {cur_map}"
            # Walk forward into the ground floor of the blue house (z: 29 -> ~21)
            page.keyboard.down("KeyW")
            page.wait_for_timeout(1100)
            page.keyboard.up("KeyW")
            page.wait_for_timeout(600)
            page.screenshot(path=str(OUT / "stage1_05_nuketown_interior.png"))

            # 6) Verify ?bench=1 query param smoke works end-to-end
            page.goto(
                f"{base_url}?reset=1&perf=ultra_low&mode=tdm&map=dust_arena&mute=1&bench=1",
                wait_until="domcontentloaded",
                timeout=30000,
            )
            page.wait_for_selector("#end-overlay:not(.hidden)", timeout=15000)
            modal_visible = page.locator("#end-overlay:not(.hidden)").count()
            print(f"QUERY ?bench=1 modal_visible={modal_visible}")
            assert modal_visible == 1, "Expected benchmark modal to be visible after ?bench=1"
            page.screenshot(path=str(OUT / "stage1_06_bench_modal.png"))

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

    report_path = OUT / "stage1_benchmark_results.json"
    report_path.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(f"Saved benchmark report to {report_path}")
    print("PAGE ERRORS:", page_errors)
    print("CONSOLE ERRORS:", console_errors)
    assert len(page_errors) == 0, f"Page errors: {page_errors}"
    assert len(console_errors) == 0, f"Console errors: {console_errors}"


if __name__ == "__main__":
    main()
