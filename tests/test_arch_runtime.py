"""Unit tests for Arch Strike Version 1 Arch Linux runtime (CLI, HTTP 206 Range server, XDG paths)."""

from __future__ import annotations

import os
from pathlib import Path
import tempfile
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from arch_strike_arch import APP_ID, APP_TITLE, HUD_IDS, MAP_IDS, MODE_IDS
from arch_strike_arch.main import build_launch_url, build_parser
from arch_strike_arch.server import LocalAssetServer
from arch_strike_arch.storage import (
    ensure_runtime_dirs,
    get_cache_dir,
    get_data_dir,
    get_webkit_data_dir,
    reset_saved_data,
)


class TestArchRuntime(unittest.TestCase):
    def test_cli_url_builder(self) -> None:
        parser = build_parser()
        args = parser.parse_args([
            "--performance",
            "--mode", "zombies",
            "--map", "nuketown_2099",
            "--hud", "gta5",
            "--zbots", "2",
            "--quick-play",
            "--mute",
        ])
        url = build_launch_url("http://127.0.0.1:9999", args)
        self.assertIn("perf=performance", url)
        self.assertIn("mode=zombies", url)
        self.assertIn("map=nuketown_2099", url)
        self.assertIn("hud=gta5", url)
        self.assertIn("zbots=2", url)
        self.assertIn("quickplay=1", url)
        self.assertIn("mute=1", url)

    def test_catalog_constants(self) -> None:
        self.assertEqual(APP_ID, "arch-strike")
        self.assertEqual(APP_TITLE, "Arch Strike Version 1")
        self.assertEqual(len(MODE_IDS), 7)
        self.assertEqual(len(MAP_IDS), 6)
        self.assertEqual(HUD_IDS, ["cod", "gta4", "gta5", "krunker"])

    def test_xdg_paths_and_safe_reset(self) -> None:
        old_d = os.environ.get("XDG_DATA_HOME")
        old_c = os.environ.get("XDG_CACHE_HOME")
        try:
            with tempfile.TemporaryDirectory() as tmp:
                data_home = Path(tmp) / "share"
                cache_home = Path(tmp) / "cache"
                os.environ["XDG_DATA_HOME"] = str(data_home)
                os.environ["XDG_CACHE_HOME"] = str(cache_home)
                self.assertEqual(get_data_dir(), data_home / "arch-strike")
                self.assertEqual(get_webkit_data_dir(), data_home / "arch-strike" / "userdata")
                self.assertEqual(get_cache_dir(), cache_home / "arch-strike")

                # Simulate ~/.local/share/arch-strike installation + WebKit userdata
                app_dir = get_data_dir() / "app"
                pkg_dir = get_data_dir() / "arch_strike_arch"
                app_dir.mkdir(parents=True, exist_ok=True)
                pkg_dir.mkdir(parents=True, exist_ok=True)
                (app_dir / "index.html").write_text("ok", encoding="utf-8")
                (pkg_dir / "__init__.py").write_text("# pkg", encoding="utf-8")

                webkit_dir, _ = ensure_runtime_dirs()
                (webkit_dir / "localstorage.sqlite").write_text("save", encoding="utf-8")
                (get_data_dir() / "legacy_webkit_state").write_text("old", encoding="utf-8")

                reset_saved_data()

                # Installed app and Python package MUST survive --reset-save!
                self.assertTrue((app_dir / "index.html").is_file())
                self.assertTrue((pkg_dir / "__init__.py").is_file())
                self.assertFalse((webkit_dir / "localstorage.sqlite").exists())
                self.assertFalse((get_data_dir() / "legacy_webkit_state").exists())
        finally:
            if old_d is None: os.environ.pop("XDG_DATA_HOME", None)
            else: os.environ["XDG_DATA_HOME"] = old_d
            if old_c is None: os.environ.pop("XDG_CACHE_HOME", None)
            else: os.environ["XDG_CACHE_HOME"] = old_c

    def test_http_server_range_and_security(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "index.html").write_text("<html>arch-strike-ok</html>", encoding="utf-8")
            (root / "data.bin").write_bytes(b"0123456789ABCDEF")

            with LocalAssetServer(root) as srv:
                # 200 OK
                with urlopen(f"{srv.base_url}/") as resp:
                    self.assertEqual(resp.status, 200)
                    self.assertIn(b"arch-strike-ok", resp.read())

                # 206 Partial Content
                req = Request(f"{srv.base_url}/data.bin", headers={"Range": "bytes=4-7"})
                with urlopen(req) as resp:
                    self.assertEqual(resp.status, 206)
                    self.assertEqual(resp.read(), b"4567")

                # 404 Not Found
                with self.assertRaises(HTTPError) as ctx404:
                    urlopen(f"{srv.base_url}/missing.js")
                self.assertEqual(ctx404.exception.code, 404)

                # 403 Path traversal blocked
                with self.assertRaises(HTTPError) as ctx403:
                    urlopen(f"{srv.base_url}/../etc/passwd")
                self.assertEqual(ctx403.exception.code, 403)

    def test_3d_asset_mime_types(self) -> None:
        expected = {
            "soldier.glb": ("model/gltf-binary", b"glTF\x02\x00\x00\x00"),
            "weapon.gltf": ("model/gltf+json", b'{"asset":{"version":"2.0"}}'),
            "mesh.bin": ("application/octet-stream", b"\x00\x01\x02\x03"),
            "tex.ktx2": ("image/ktx2", b"\xabKTX 20\xbb\r\n\x1a\n"),
            "draco.wasm": ("application/wasm", b"\x00asm\x01\x00\x00\x00"),
        }
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for fname, (_mime, payload) in expected.items():
                (root / fname).write_bytes(payload)

            with LocalAssetServer(root) as srv:
                for fname, (mime, payload) in expected.items():
                    with urlopen(f"{srv.base_url}/{fname}") as resp:
                        self.assertEqual(resp.status, 200)
                        self.assertEqual(resp.headers.get("Content-Type"), mime)
                        self.assertEqual(resp.read(), payload)

                req = Request(f"{srv.base_url}/soldier.glb", headers={"Range": "bytes=0-3"})
                with urlopen(req) as resp:
                    self.assertEqual(resp.status, 206)
                    self.assertEqual(resp.headers.get("Content-Type"), "model/gltf-binary")
                    self.assertEqual(resp.read(), b"glTF")

    def test_state_api_persistence_across_ports_and_reset(self) -> None:
        import json
        from arch_strike_arch.storage import get_save_file

        old_d = os.environ.get("XDG_DATA_HOME")
        try:
            with tempfile.TemporaryDirectory() as tmp:
                data_home = Path(tmp) / "share"
                root = Path(tmp) / "web"
                root.mkdir(parents=True, exist_ok=True)
                (root / "index.html").write_text("ok", encoding="utf-8")
                os.environ["XDG_DATA_HOME"] = str(data_home)

                sample = {
                    "version": 2,
                    "profile": {"name": "Operador", "credits": 77777, "kills": 42},
                    "weaponConfigs": {"scar_h": {"customName": "Mi Bestia"}},
                }
                payload = json.dumps(sample).encode("utf-8")

                with LocalAssetServer(root) as srv1:
                    port1 = srv1.port
                    with urlopen(f"{srv1.base_url}/api/state") as resp:
                        self.assertEqual(resp.status, 204)

                    # Invalid JSON rejected with 400
                    bad_req = Request(
                        f"{srv1.base_url}/api/state",
                        data=b"{not-json",
                        method="POST",
                        headers={"Content-Type": "application/json"},
                    )
                    with self.assertRaises(HTTPError) as ctx400:
                        urlopen(bad_req)
                    self.assertEqual(ctx400.exception.code, 400)

                    # Oversized payload rejected with 413
                    big_req = Request(
                        f"{srv1.base_url}/api/state",
                        data=b'{"x":"' + (b"a" * (513 * 1024)) + b'"}',
                        method="POST",
                        headers={"Content-Type": "application/json"},
                    )
                    with self.assertRaises(HTTPError) as ctx413:
                        urlopen(big_req)
                    self.assertEqual(ctx413.exception.code, 413)

                    # Save valid state atomically
                    post_req = Request(
                        f"{srv1.base_url}/api/state",
                        data=payload,
                        method="POST",
                        headers={"Content-Type": "application/json"},
                    )
                    with urlopen(post_req) as resp:
                        self.assertEqual(resp.status, 200)
                        body = json.loads(resp.read().decode("utf-8"))
                        self.assertTrue(body["ok"])

                save_file = get_save_file()
                self.assertTrue(save_file.is_file())

                # Re-open a brand new server on a different random port and confirm disk persistence
                with LocalAssetServer(root) as srv2:
                    port2 = srv2.port
                    self.assertNotEqual(port1, port2)
                    with urlopen(f"{srv2.base_url}/api/state") as resp:
                        self.assertEqual(resp.status, 200)
                        loaded = json.loads(resp.read().decode("utf-8"))
                        self.assertEqual(loaded["profile"]["credits"], 77777)
                        self.assertEqual(loaded["weaponConfigs"]["scar_h"]["customName"], "Mi Bestia")

                    reset_saved_data()
                    self.assertFalse(save_file.exists())

                    with urlopen(f"{srv2.base_url}/api/state") as resp:
                        self.assertEqual(resp.status, 204)
        finally:
            if old_d is None:
                os.environ.pop("XDG_DATA_HOME", None)
            else:
                os.environ["XDG_DATA_HOME"] = old_d


if __name__ == "__main__":
    unittest.main()
