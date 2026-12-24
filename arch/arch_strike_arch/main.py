"""CLI entrypoint for Arch Strike Version 1 on Arch Linux."""

from __future__ import annotations

import argparse
import sys
from urllib.parse import urlencode

from . import APP_TITLE, HUD_IDS, MAP_IDS, MODE_IDS, __version__
from .gui import launch_browser_fallback, launch_gtk_window
from .server import LocalAssetServer, find_icon_path, find_web_root
from .storage import reset_saved_data


def parse_window_size(value: str) -> tuple[int, int]:
    parts = value.lower().split("x")
    if len(parts) != 2:
        raise argparse.ArgumentTypeError("Usa el formato ANCHOxALTO, ej: 1366x768")
    try:
        w, h = int(parts[0]), int(parts[1])
    except ValueError as exc:
        raise argparse.ArgumentTypeError("Ancho y alto deben ser números enteros") from exc
    if w < 640 or h < 400 or w > 3840 or h > 2160:
        raise argparse.ArgumentTypeError("Resolución fuera de rango (640x400 a 3840x2160)")
    return w, h


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="arch-strike",
        description=f"{APP_TITLE} — Shooter 3D nativo para Arch Linux (GTK3 + WebKit2GTK).",
    )
    parser.add_argument("-f", "--fullscreen", action="store_true", help="Iniciar en pantalla completa (F11).")
    parser.add_argument("--performance", action="store_true", help="Modo Rendimiento (ThinkPad T420 / Intel HD 3000).")
    parser.add_argument("--ultra-low", action="store_true", help="Modo Ultra Bajo (50%% escala, 30 FPS máx.).")
    parser.add_argument("--window-size", type=parse_window_size, default=(1280, 720), help="Tamaño de ventana ANCHOxALTO.")
    parser.add_argument("--mode", choices=MODE_IDS, help="Modo de juego inicial.")
    parser.add_argument("--map", choices=MAP_IDS, help="Mapa inicial.")
    parser.add_argument("--hud", choices=HUD_IDS, help="Tema de HUD (cod, gta4, gta5, krunker).")
    parser.add_argument("--zbots", type=int, choices=[0, 1, 2, 3], help="Bots de apoyo en modo Zombies (0=Solo).")
    parser.add_argument("--quick-play", action="store_true", help="Desplegar directo a partida.")
    parser.add_argument("--mute", action="store_true", help="Iniciar silenciado.")
    parser.add_argument("--reset-save", action="store_true", help="Reiniciar progreso y armas guardadas.")
    parser.add_argument("--no-dmabuf", action="store_true", help="Desactivar DMABUF de WebKit (NVIDIA/Wayland).")
    parser.add_argument("--software-gl", action="store_true", help="Forzar Mesa llvmpipe.")
    parser.add_argument("--devtools", action="store_true", help="Habilitar inspector WebKitGTK.")
    parser.add_argument("--browser", action="store_true", help="Abrir en ventana Chromium/Firefox.")
    parser.add_argument("--web-root", help="Ruta alternativa al directorio compilado.")
    parser.add_argument("--list-modes", action="store_true", help="Listar los 7 modos de juego.")
    parser.add_argument("--list-maps", action="store_true", help="Listar los 6 mapas.")
    parser.add_argument("--list-huds", action="store_true", help="Listar los 4 temas de HUD.")
    parser.add_argument("--smoke-test-ms", type=int, default=0, help=argparse.SUPPRESS)
    parser.add_argument("--version", action="version", version=f"{APP_TITLE} v{__version__}")
    return parser


def build_launch_url(base_url: str, args: argparse.Namespace) -> str:
    params: dict[str, str] = {"arch": "1"}
    if getattr(args, "ultra_low", False):
        params["perf"] = "ultra_low"
    elif getattr(args, "performance", False):
        params["perf"] = "performance"
    if args.mode:
        params["mode"] = args.mode
    if args.map:
        params["map"] = args.map
    if args.hud:
        params["hud"] = args.hud
    if args.zbots is not None:
        params["zbots"] = str(args.zbots)
    if args.quick_play:
        params["quickplay"] = "1"
    if args.mute:
        params["mute"] = "1"
    if args.reset_save:
        params["reset"] = "1"
    return f"{base_url}/?{urlencode(params)}"


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.list_modes:
        print("\n".join(MODE_IDS))
        return 0
    if args.list_maps:
        print("\n".join(MAP_IDS))
        return 0
    if args.list_huds:
        print("\n".join(HUD_IDS))
        return 0

    if args.reset_save:
        reset_saved_data()

    try:
        web_root = find_web_root(args.web_root)
    except FileNotFoundError as exc:
        print(f"[Arch Strike] {exc}", file=sys.stderr)
        return 1

    icon_path = find_icon_path()
    win_w, win_h = args.window_size

    with LocalAssetServer(web_root) as srv:
        url = build_launch_url(srv.base_url, args)
        if args.browser:
            return launch_browser_fallback(url, fullscreen=args.fullscreen)
        try:
            return launch_gtk_window(
                url,
                icon_path=icon_path,
                width=win_w,
                height=win_h,
                fullscreen=args.fullscreen,
                devtools=args.devtools,
                smoke_test_ms=args.smoke_test_ms,
                no_dmabuf=args.no_dmabuf,
                software_gl=args.software_gl,
            )
        except Exception as exc:
            print(
                f"[Arch Strike] No se pudo abrir GTK3/WebKit2GTK ({exc}).\n"
                "En Arch Linux instala: sudo pacman -S --needed python python-gobject gtk3 webkit2gtk-4.1\n"
                "Usando navegador alternativo...",
                file=sys.stderr,
            )
            return launch_browser_fallback(url, fullscreen=args.fullscreen)


if __name__ == "__main__":
    raise SystemExit(main())
