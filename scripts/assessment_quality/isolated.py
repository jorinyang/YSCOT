"""Start an empty classroom on loopback. No existing installation or account is used."""

from contextlib import contextmanager
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
from urllib.parse import urlencode

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


class Classroom:
    def __init__(self, port):
        self.port = port
        self.session = ""
        self.room = ""

    def request(self, route, data=None, staff=True):
        query = (
            ("&" if "?" in route else "?") + urlencode({"room": self.room})
            if self.room
            else ""
        )
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=120)
        headers = {"Content-Type": "application/json"}
        if staff and self.session:
            headers["Cookie"] = self.session
        try:
            body = (
                json.dumps(data, ensure_ascii=False).encode()
                if data is not None
                else None
            )
            conn.request("POST" if body else "GET", route + query, body, headers)
            reply = conn.getresponse()
            if route == "/auth/local":
                self.session = next(
                    v.split(";")[0]
                    for k, v in reply.getheaders()
                    if k.lower() == "set-cookie" and v.startswith("gtsc_teacher=")
                )
            return reply.status, json.loads(reply.read())
        finally:
            conn.close()

    def call(self, route, data=None, staff=True):
        status, out = self.request("/api/" + route, data, staff)
        if status != 200 or not out.get("ok"):
            raise RuntimeError(f"{route} HTTP {status}: {out.get('error', '')[:100]}")
        return out

    def create(self, label):
        self.room = ""
        self.room = self.call(
            "rooms/create",
            dict(
                title="合成课堂 · " + label,
                project="质量复核",
                city="杭州市",
                province="浙江省",
                date="2026-12-31",
            ),
        )["code"]


@contextmanager
def isolated(live):
    key = os.environ.get("DEEPSEEK_API_KEY") if live else None
    if live and not key:
        raise SystemExit("Set DEEPSEEK_API_KEY for the opt-in live run.")
    with tempfile.TemporaryDirectory(prefix="yscot-quality-") as tmp:
        root = Path(tmp)
        app = root / "templates"
        src = ROOT / "templates"
        for folder in ("", "course", "course-package-template", "assets", "materials"):
            dst = app / folder
            dst.mkdir(parents=True, exist_ok=True)
            for f in (src / folder).iterdir():
                if not f.is_file() or f.is_symlink() or f.name.startswith("."):
                    continue
                if f.suffix in {".html", ".mjs", ".js", ".css"}:
                    shutil.copyfile(f, dst / f.name)
        entry = app / "server.mjs"
        code = entry.read_text(encoding="utf8")
        old = "server.listen(PORT,'0.0.0.0',"
        if code.count(old) != 1 or (app / "data").exists():
            raise RuntimeError("Check isolated startup after server changes")
        entry.write_text(
            code.replace(old, "server.listen(PORT,'127.0.0.1',"), encoding="utf8"
        )
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        keep = {
            "PATH",
            "SYSTEMROOT",
            "TEMP",
            "TMP",
            "HOME",
            "USERPROFILE",
            "COMSPEC",
            "WINDIR",
            "LOCALAPPDATA",
            "APPDATA",
            "PATHEXT",
        }
        password = secrets.token_hex(24)
        env = {k: v for k, v in os.environ.items() if k.upper() in keep}
        env.update(
            PORT=str(port),
            REQUIRE_AUTH="1",
            SESSION_SECRET=secrets.token_hex(32),
            LOCAL_TEACHER_PASSWORD=password,
        )
        if live:
            env.update(DEEPSEEK_API_KEY=key, DEEPSEEK_MODEL="deepseek-flash")
        server = subprocess.Popen(
            ["node", "--import", (HERE / "usage.mjs").as_uri(), "server.mjs"],
            cwd=app,
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            client = Classroom(port)
            for _ in range(125):
                if server.poll() is not None:
                    raise RuntimeError("Isolated service stopped")
                try:
                    client.call("ping")
                    break
                except (OSError, RuntimeError):
                    time.sleep(0.08)
            else:
                raise RuntimeError("Isolated service did not start")
            if client.request("/auth/local", dict(password=password))[0] != 200:
                raise RuntimeError("Local sign-in failed")
            yield client, root / "usage.jsonl"
        finally:
            server.terminate()
            server.wait(timeout=10)
