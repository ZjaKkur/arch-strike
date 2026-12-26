"""XDG Base Directory storage helpers for Arch Strike Version 1."""

from __future__ import annotations

import os
from pathlib import Path
import shutil

from . import APP_ID


def get_data_dir() -> Path:
    base = os.environ.get("XDG_DATA_HOME") or str(Path.home() / ".local" / "share")
    return Path(base) / APP_ID


def get_cache_dir() -> Path:
    base = os.environ.get("XDG_CACHE_HOME") or str(Path.home() / ".cache")
    return Path(base) / APP_ID


def get_webkit_data_dir() -> Path:
    return get_data_dir() / "userdata"


def ensure_runtime_dirs() -> tuple[Path, Path]:
    webkit_data_dir = get_webkit_data_dir()
    cache_dir = get_cache_dir()
    webkit_data_dir.mkdir(parents=True, exist_ok=True)
    cache_dir.mkdir(parents=True, exist_ok=True)
    return webkit_data_dir, cache_dir


PROTECTED_INSTALL_ENTRIES = {"app", "arch_strike_arch"}
SAVE_FILENAME = "save_v1.json"


def get_save_file() -> Path:
    return get_data_dir() / SAVE_FILENAME


def reset_saved_data() -> None:
    save_file = get_save_file()
    if save_file.exists():
        try:
            save_file.unlink()
        except OSError:
            pass
    webkit_data_dir = get_webkit_data_dir()
    if webkit_data_dir.exists():
        shutil.rmtree(webkit_data_dir, ignore_errors=True)
    # Clean legacy top-level WebKit entries while strictly preserving installed app/ and arch_strike_arch/
    data_dir = get_data_dir()
    if data_dir.exists():
        for child in data_dir.iterdir():
            if child.name in PROTECTED_INSTALL_ENTRIES or child.name == "userdata":
                continue
            if child.is_dir():
                shutil.rmtree(child, ignore_errors=True)
            else:
                try:
                    child.unlink()
                except OSError:
                    pass
    webkit_data_dir.mkdir(parents=True, exist_ok=True)
