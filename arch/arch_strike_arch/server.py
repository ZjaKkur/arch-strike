"""Localhost static HTTP server with HTTP 206 Range support for WebKit2GTK."""

from __future__ import annotations

from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import mimetypes
import os
import re
import tempfile
import threading
from urllib.parse import unquote, urlsplit

from . import APP_ID
from .storage import get_save_file

STATE_API_PATH = "/api/state"
MAX_STATE_BYTES = 512 * 1024
_STATE_LOCK = threading.Lock()

MIME_MAP = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".woff2": "font/woff2",
    ".ico": "image/x-icon",
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".bin": "application/octet-stream",
    ".ktx2": "image/ktx2",
    ".wasm": "application/wasm",
}

RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")


def find_web_root(explicit_root: str | Path | None = None) -> Path:
    here = Path(__file__).resolve()
    candidates: list[Path] = []
    if explicit_root:
        candidates.append(Path(explicit_root).expanduser())
    candidates.append(here.parents[2] / "dist")
    candidates.append(here.parents[1] / "app")
    candidates.append(Path("/usr/share") / APP_ID / "app")
    candidates.append(Path.home() / ".local" / "share" / APP_ID / "app")

    for path in candidates:
        resolved = path.resolve()
        if (resolved / "index.html").is_file():
            return resolved

    searched = ", ".join(str(c) for c in candidates)
    raise FileNotFoundError(
        "No se encontró el compilado web (dist/index.html). "
        f"Ejecuta 'make build' o 'npm run build' primero. Rutas revisadas: {searched}"
    )


def find_icon_path() -> Path | None:
    here = Path(__file__).resolve()
    candidates = [
        here.parents[2] / "assets" / f"{APP_ID}.svg",
        Path("/usr/share/icons/hicolor/scalable/apps") / f"{APP_ID}.svg",
        Path.home() / ".local" / "share" / "icons" / "hicolor" / "scalable" / "apps" / f"{APP_ID}.svg",
    ]
    for path in candidates:
        if path.is_file():
            return path.resolve()
    return None


def _guess_mime(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in MIME_MAP:
        return MIME_MAP[ext]
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed or "application/octet-stream"


def _parse_range(header: str | None, total_size: int) -> tuple[int, int] | None | bool:
    if not header:
        return None
    m = RANGE_RE.match(header.strip())
    if not m:
        return False
    start_s, end_s = m.groups()
    if not start_s and not end_s:
        return False
    if start_s == "":
        suffix = int(end_s)
        if suffix <= 0:
            return False
        start = max(0, total_size - suffix)
        end = total_size - 1
    else:
        start = int(start_s)
        end = int(end_s) if end_s else total_size - 1
    if start >= total_size or start > end:
        return False
    end = min(end, total_size - 1)
    return start, end


def _make_handler(web_root: Path, state_file: Path | None = None):
    root_resolved = web_root.resolve()

    class AssetHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args) -> None:  # noqa: A002
            return

        def _state_path(self) -> Path:
            return state_file if state_file is not None else get_save_file()

        def _is_loopback(self) -> bool:
            return self.client_address[0] in ("127.0.0.1", "::1")

        def _send_json(self, status: HTTPStatus, payload: bytes, send_body: bool = True) -> None:
            self.close_connection = True
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Connection", "close")
            self.end_headers()
            if send_body and payload:
                try:
                    self.wfile.write(payload)
                except (BrokenPipeError, ConnectionResetError):
                    pass

        def _handle_state_get(self, send_body: bool) -> None:
            if not self._is_loopback():
                self.send_error(HTTPStatus.FORBIDDEN)
                return
            sf = self._state_path()
            with _STATE_LOCK:
                if not sf.is_file():
                    self.close_connection = True
                    self.send_response(HTTPStatus.NO_CONTENT)
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("Content-Length", "0")
                    self.send_header("Connection", "close")
                    self.end_headers()
                    return
                try:
                    raw = sf.read_bytes()
                    parsed = json.loads(raw.decode("utf-8"))
                    if not isinstance(parsed, dict):
                        raise ValueError("State root must be an object")
                except (OSError, UnicodeDecodeError, ValueError, json.JSONDecodeError):
                    self.close_connection = True
                    self.send_response(HTTPStatus.NO_CONTENT)
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("Content-Length", "0")
                    self.send_header("Connection", "close")
                    self.end_headers()
                    return
            self._send_json(HTTPStatus.OK, raw, send_body=send_body)

        def _handle_state_post(self) -> None:
            if not self._is_loopback():
                self.send_error(HTTPStatus.FORBIDDEN)
                return
            raw_len = self.headers.get("Content-Length")
            try:
                content_len = int(raw_len) if raw_len is not None else -1
            except ValueError:
                content_len = -1
            if content_len <= 0:
                self._send_json(HTTPStatus.BAD_REQUEST, b'{"error":"invalid_content_length"}')
                return
            if content_len > MAX_STATE_BYTES:
                # Drain a bounded amount so HTTP/1.1 clients receive 413 instead of BrokenPipeError
                to_drain = min(content_len, MAX_STATE_BYTES * 2)
                while to_drain > 0:
                    chunk = self.rfile.read(min(65536, to_drain))
                    if not chunk:
                        break
                    to_drain -= len(chunk)
                self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, b'{"error":"state_too_large"}')
                return
            try:
                body = self.rfile.read(content_len)
                if len(body) != content_len:
                    self._send_json(HTTPStatus.BAD_REQUEST, b'{"error":"truncated_body"}')
                    return
                parsed = json.loads(body.decode("utf-8"))
                if not isinstance(parsed, dict):
                    raise ValueError("State root must be an object")
            except (OSError, UnicodeDecodeError, ValueError, json.JSONDecodeError):
                self._send_json(HTTPStatus.BAD_REQUEST, b'{"error":"invalid_json"}')
                return

            payload = json.dumps(parsed, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            if len(payload) > MAX_STATE_BYTES:
                self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, b'{"error":"state_too_large"}')
                return

            sf = self._state_path()
            with _STATE_LOCK:
                sf.parent.mkdir(parents=True, exist_ok=True)
                tmp_path: Path | None = None
                try:
                    with tempfile.NamedTemporaryFile(
                        mode="wb",
                        dir=sf.parent,
                        prefix=".save_v1_",
                        suffix=".tmp",
                        delete=False,
                    ) as fh:
                        tmp_path = Path(fh.name)
                        fh.write(payload)
                        fh.flush()
                        os.fsync(fh.fileno())
                    os.replace(tmp_path, sf)
                    tmp_path = None
                except OSError:
                    if tmp_path is not None:
                        try:
                            tmp_path.unlink(missing_ok=True)
                        except OSError:
                            pass
                    self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, b'{"error":"write_failed"}')
                    return

            resp = json.dumps({"ok": True, "bytes": len(payload)}).encode("utf-8")
            self._send_json(HTTPStatus.OK, resp)

        def _handle_state_delete(self) -> None:
            if not self._is_loopback():
                self.send_error(HTTPStatus.FORBIDDEN)
                return
            sf = self._state_path()
            with _STATE_LOCK:
                try:
                    sf.unlink(missing_ok=True)
                except OSError:
                    self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, b'{"error":"delete_failed"}')
                    return
            self._send_json(HTTPStatus.OK, b'{"ok":true}')

        def _resolve_target(self) -> Path | HTTPStatus:
            raw_path = urlsplit(self.path).path
            rel = unquote(raw_path).lstrip("/")
            if not rel:
                rel = "index.html"
            if ".." in Path(rel).parts:
                return HTTPStatus.FORBIDDEN
            candidate = (root_resolved / rel).resolve()
            if not candidate.is_relative_to(root_resolved):
                return HTTPStatus.FORBIDDEN
            if candidate.is_dir():
                candidate = (candidate / "index.html").resolve()
                if not candidate.is_relative_to(root_resolved):
                    return HTTPStatus.FORBIDDEN
            if not candidate.is_file():
                return HTTPStatus.NOT_FOUND
            return candidate

        def _serve(self, send_body: bool) -> None:
            if urlsplit(self.path).path == STATE_API_PATH:
                self._handle_state_get(send_body=send_body)
                return
            target = self._resolve_target()
            if isinstance(target, HTTPStatus):
                self.send_error(target)
                return
            try:
                file_size = target.stat().st_size
            except OSError:
                self.send_error(HTTPStatus.NOT_FOUND)
                return

            rng = _parse_range(self.headers.get("Range"), file_size)
            if rng is False:
                self.close_connection = True
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{file_size}")
                self.send_header("Content-Length", "0")
                self.send_header("Connection", "close")
                self.end_headers()
                return

            content_type = _guess_mime(target)
            if rng is None:
                start, end = 0, max(0, file_size - 1)
                status = HTTPStatus.OK
                content_length = file_size
            else:
                start, end = rng
                status = HTTPStatus.PARTIAL_CONTENT
                content_length = (end - start) + 1

            self.close_connection = True
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(content_length))
            self.send_header("Cache-Control", "no-cache")
            if status == HTTPStatus.PARTIAL_CONTENT:
                self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
            self.send_header("Connection", "close")
            self.end_headers()

            if not send_body or content_length == 0:
                return
            try:
                with target.open("rb") as fh:
                    fh.seek(start)
                    remaining = content_length
                    while remaining > 0:
                        chunk = fh.read(min(65536, remaining))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def do_GET(self) -> None:  # noqa: N802
            self._serve(send_body=True)

        def do_HEAD(self) -> None:  # noqa: N802
            self._serve(send_body=False)

        def do_POST(self) -> None:  # noqa: N802
            if urlsplit(self.path).path == STATE_API_PATH:
                self._handle_state_post()
                return
            self.send_error(HTTPStatus.METHOD_NOT_ALLOWED)

        def do_DELETE(self) -> None:  # noqa: N802
            if urlsplit(self.path).path == STATE_API_PATH:
                self._handle_state_delete()
                return
            self.send_error(HTTPStatus.METHOD_NOT_ALLOWED)

    return AssetHandler


class LocalAssetServer:
    def __init__(self, web_root: Path, state_file: Path | None = None):
        self.web_root = web_root.resolve()
        self.state_file = state_file.resolve() if state_file is not None else None
        self._server: ThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None
        self.port: int = 0

    @property
    def base_url(self) -> str:
        if not self._server:
            raise RuntimeError("Server is not running")
        return f"http://127.0.0.1:{self.port}"

    def start(self) -> "LocalAssetServer":
        if self._server is not None:
            return self
        handler = _make_handler(self.web_root, self.state_file)
        self._server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self._server.daemon_threads = True
        self.port = self._server.server_address[1]
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()
        return self

    def stop(self) -> None:
        if self._server is not None:
            try:
                self._server.shutdown()
            except Exception:
                pass
            try:
                self._server.server_close()
            except Exception:
                pass
            self._server = None
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None

    def __enter__(self) -> "LocalAssetServer":
        return self.start()

    def __exit__(self, exc_type, exc, tb) -> None:
        self.stop()
