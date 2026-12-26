"""큐쳇 로컬 서버. 파이썬 표준 라이브러리만 사용합니다."""
import base64
import difflib
import fnmatch
import hashlib
import html
import ipaddress
import json
import math
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import zipfile
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from tray import TRAY

FROZEN = getattr(sys, "frozen", False)  # QwenChat.exe로 실행 중인지
BASE = Path(sys.executable if FROZEN else __file__).resolve().parent
WEB = Path(getattr(sys, "_MEIPASS", BASE)).resolve() / "web"
DATA = Path(os.environ.get("QWEN_CHAT_DATA") or BASE / "data")
CHATS = DATA / "chats"
BACKUPS = DATA / "backups"
IMAGES = DATA / "images"
COMICS = DATA / "comics"
TRAIN = Path(os.environ.get("QWEN_CHAT_TRAIN") or BASE / "train")
OLLAMA = "http://127.0.0.1:11434"
PORT = int(os.environ.get("QWEN_CHAT_PORT", "8765"))
TOKEN = secrets.token_urlsafe(24)
VERSION = "1.1.3"  # UPDATELOG.md와 같은 번호를 씁니다.
WINDOWS = os.name == "nt"
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
LOCK = threading.RLock()
RUNNING = {}
LIVE = {"windows": 0, "seen": time.monotonic() + 100}
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", ".idea", ".vs", ".godot", "dist", "build"}
MAX_READ = 2_000_000
MIME = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".ttf": "font/ttf",
}


class UserError(Exception):
    """화면에 그대로 보여 줄 오류."""


# ---------- 저장 ----------
def read_json(path, default):
    try:
        return json.loads(path.read_text("utf-8"))
    except FileNotFoundError:
        return default


def write_json(path, value):
    with LOCK:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_text(json.dumps(value, ensure_ascii=False), "utf-8")
        os.replace(tmp, path)


def chat_path(chat_id):
    if not ID_RE.match(chat_id):
        raise UserError("잘못된 대화 ID입니다.")
    return CHATS / f"{chat_id}.json"


META = {}


def chat_meta(chat):
    return {k: chat.get(k) for k in ("id", "title", "created", "updated", "pinned", "projectId", "archived", "unread", "story")}


def load_meta():
    CHATS.mkdir(parents=True, exist_ok=True)
    for path in CHATS.glob("*.json"):
        try:
            chat = read_json(path, None)
            META[chat["id"]] = chat_meta(chat)
        except (ValueError, KeyError, TypeError):
            print(f"읽을 수 없는 대화 파일을 건너뜁니다: {path.name}")


def node_text(node):
    if node.get("role") == "user":
        return node.get("text", "")
    return "\n".join(p.get("text", "") for p in node.get("parts", []) if p.get("type") == "text")


def search_chats(query):
    needle = query.casefold()
    found = []
    for meta in sorted(list(META.values()), key=lambda m: -(m.get("updated") or 0)):
        snippet = ""
        hit = needle in (meta.get("title") or "").casefold()
        try:
            chat = read_json(chat_path(meta["id"]), {})
        except ValueError:
            continue
        for node in chat.get("nodes", {}).values():
            text = node_text(node)
            at = text.casefold().find(needle)
            if at >= 0:
                snippet = " ".join(text[max(0, at - 30):at + 70].split())
                hit = True
                break
        if hit:
            found.append({**meta, "snippet": snippet})
        if len(found) >= 40:
            break
    return found


# ---------- 작업 폴더 ----------
def decode(raw):
    if b"\0" in raw[:8000]:
        raise UserError("텍스트 파일이 아닙니다.")
    for enc in ("utf-8", "cp949"):
        try:
            return raw.decode(enc), enc
        except UnicodeDecodeError:
            pass
    raise UserError("글자 인코딩을 알 수 없는 파일입니다.")


def workspace(root):
    if not root:
        raise UserError("작업 폴더가 연결되지 않았습니다.")
    items = root if isinstance(root, list) else [root]
    out = []
    for item in items:
        path = Path(str(item))
        if not path.is_absolute() or not path.is_dir():
            raise UserError(f"폴더를 찾을 수 없습니다: {item}")
        resolved = path.resolve()
        if resolved not in out:
            out.append(resolved)
    if not out:
        raise UserError("작업 폴더가 연결되지 않았습니다.")
    return out


def inside(roots, sub):
    target = Path(str(sub or "."))
    if target.is_absolute():
        target = target.resolve()
        if any(target == root or root in target.parents for root in roots):
            return target
        raise UserError("작업 폴더 밖의 경로는 사용할 수 없습니다.")
    for root in roots:  # 상대 경로는 그 파일이 실제로 있는 첫 번째 폴더를 씁니다.
        cand = (root / target).resolve()
        if cand.exists() and (cand == root or root in cand.parents):
            return cand
    base = (roots[0] / target).resolve()
    if base != roots[0] and roots[0] not in base.parents:  # ..로 폴더 밖으로 나가지 못하게 막습니다.
        raise UserError("작업 폴더 밖의 경로는 사용할 수 없습니다.")
    return base


def walk(root):
    for folder, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and not os.path.islink(os.path.join(folder, d)))
        for name in sorted(files):
            yield Path(folder) / name


def rel(roots, path):
    if len(roots) == 1:
        return path.relative_to(roots[0]).as_posix()
    return str(path)  # 폴더가 여러 개면 이름이 겹치지 않게 전체 경로를 씁니다.


def tool_list_files(roots, args):
    base = inside(roots, args.get("path"))
    if not base.is_dir():
        raise UserError("폴더가 아닙니다.")
    pattern = str(args.get("pattern") or "").strip()
    if pattern:
        out = []
        for path in walk(base):
            name = rel(roots, path)
            if fnmatch.fnmatch(name, pattern) or fnmatch.fnmatch(path.name, pattern):
                out.append(name)
            if len(out) >= 300:
                out.append("... (300개까지만 표시)")
                break
    else:
        entries = sorted(base.iterdir(), key=lambda p: (p.is_file(), p.name.lower()))
        out = [rel(roots, p) + ("/" if p.is_dir() else "") for p in entries[:300]]
        if len(entries) > 300:
            out.append(f"... (전체 {len(entries)}개 중 300개)")
    return {"text": "\n".join(out) or "(비어 있음)"}


def as_int(value, default):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def load_text(path):
    if not path.is_file():
        raise UserError("파일을 찾을 수 없습니다.")
    if path.stat().st_size > MAX_READ:
        raise UserError("파일이 너무 큽니다(2MB 초과).")
    return decode(path.read_bytes())


def tool_read_file(roots, args):
    text, _ = load_text(inside(roots, args.get("path")))
    lines = text.splitlines()
    start = max(1, as_int(args.get("start_line"), 1))
    end = min(len(lines), as_int(args.get("end_line"), len(lines)))
    body = "\n".join(lines[start - 1:end])
    if start > 1 or end < len(lines):
        body = f"[{start}-{end} / 전체 {len(lines)}줄]\n{body}"
    return {"text": body or "(빈 파일)"}


def tool_search_files(roots, args):
    query = str(args.get("query") or "")
    if not query:
        raise UserError("검색어가 비어 있습니다.")
    needle, out = query.casefold(), []
    for path in walk(inside(roots, args.get("path"))):
        try:
            if path.stat().st_size > MAX_READ:
                continue
            text, _ = decode(path.read_bytes())
        except (UserError, OSError):
            continue
        for number, line in enumerate(text.splitlines(), 1):
            if needle in line.casefold():
                out.append(f"{rel(roots, path)}:{number}: {line.strip()[:200]}")
                if len(out) >= 100:
                    return {"text": "\n".join(out) + "\n... (100개까지만 표시)"}
    return {"text": "\n".join(out) or "일치하는 내용이 없습니다."}


def plan_change(roots, name, args):
    """(경로, 이전 바이트 또는 None, 새 바이트, diff)를 돌려줍니다."""
    path = inside(roots, args.get("path"))
    if path.is_dir() or any(path == root for root in roots):
        raise UserError("파일 경로가 필요합니다.")
    old_raw, old, enc, crlf = None, "", "utf-8", False
    if path.exists():
        if path.stat().st_size > MAX_READ:
            raise UserError("파일이 너무 큽니다(2MB 초과).")
        old_raw = path.read_bytes()
        old, enc = decode(old_raw)
        crlf = "\r\n" in old
        old = old.replace("\r\n", "\n")
    if name == "write_file":
        new = str(args.get("content") or "").replace("\r\n", "\n")
    else:
        if old_raw is None:
            raise UserError("파일을 찾을 수 없습니다.")
        find = str(args.get("old_text") or "").replace("\r\n", "\n")
        put = str(args.get("new_text") or "").replace("\r\n", "\n")
        count = old.count(find) if find else 0
        if count == 0:
            raise UserError("old_text가 파일에 없습니다. read_file로 정확한 내용을 확인하세요.")
        if count > 1:
            raise UserError(f"old_text가 {count}곳에 있습니다. 앞뒤 줄을 더 포함해 한 곳만 가리키세요.")
        new = old.replace(find, put, 1)
    if old_raw is not None and new == old:
        raise UserError("바뀌는 내용이 없습니다.")
    diff = "\n".join(list(difflib.unified_diff(old.splitlines(), new.splitlines(), lineterm="", n=3))[2:])
    out = new.replace("\n", "\r\n") if crlf else new
    try:
        raw = out.encode(enc)
    except UnicodeEncodeError:
        raw = out.encode("utf-8")
    return path, old_raw, raw, diff


def apply_change(roots, name, args):
    path, old_raw, raw, diff = plan_change(roots, name, args)
    backup = secrets.token_hex(8)
    BACKUPS.mkdir(parents=True, exist_ok=True)
    if old_raw is not None:
        (BACKUPS / f"{backup}.old").write_bytes(old_raw)
    (BACKUPS / f"{backup}.new").write_bytes(raw)
    write_json(BACKUPS / f"{backup}.json", {"path": str(path), "existed": old_raw is not None})
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(raw)
    return {"text": f"저장했습니다: {rel(roots, path)}", "diff": diff, "backup": backup}


def revert(backup):
    if not ID_RE.match(backup):
        raise UserError("잘못된 백업입니다.")
    info = read_json(BACKUPS / f"{backup}.json", None)
    if not info:
        raise UserError("백업을 찾을 수 없습니다.")
    path = Path(info["path"])
    if not path.is_file() or path.read_bytes() != (BACKUPS / f"{backup}.new").read_bytes():
        raise UserError("그 뒤에 파일이 다시 바뀌어 되돌릴 수 없습니다. 나중 변경부터 되돌려 주세요.")
    if info["existed"]:
        path.write_bytes((BACKUPS / f"{backup}.old").read_bytes())
    else:
        path.unlink()
    return {"ok": True}


def kill_tree(proc):
    if proc.poll() is not None:
        return
    if WINDOWS:
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True, creationflags=NO_WINDOW)
    else:
        os.killpg(proc.pid, signal.SIGKILL)


def tool_run_command(roots, args, run_id):
    command = str(args.get("command") or "").strip()
    if not command:
        raise UserError("명령이 비어 있습니다.")
    extra = {"creationflags": NO_WINDOW} if WINDOWS else {"start_new_session": True}
    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1"}
    proc = subprocess.Popen(command, shell=True, cwd=str(roots[0]), env=env, stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, **extra)
    RUNNING[run_id] = proc
    note = ""
    try:
        try:
            out, _ = proc.communicate(timeout=180)
        except subprocess.TimeoutExpired:
            kill_tree(proc)
            out, _ = proc.communicate()
            note = "\n(180초가 지나 중단했습니다)"
    finally:
        RUNNING.pop(run_id, None)
    try:
        text = out.decode("utf-8")
    except UnicodeDecodeError:
        text = out.decode("cp949" if WINDOWS else "utf-8", "replace")
    if len(text) > 20000:
        text = text[:8000] + "\n... (중간 생략) ...\n" + text[-12000:]
    return {"text": f"종료 코드 {proc.returncode}{note}\n{text.strip()}", "code": proc.returncode}


# ---------- 웹 ----------
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36"


def check_public(url):
    parts = urllib.parse.urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise UserError("http 또는 https 주소만 열 수 있습니다.")
    try:
        infos = socket.getaddrinfo(parts.hostname, parts.port or 443, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError):
        raise UserError(f"주소를 찾을 수 없습니다: {parts.hostname}")
    for info in infos:
        if not ipaddress.ip_address(info[4][0].split("%")[0]).is_global:
            raise UserError("내부 네트워크 주소는 열 수 없습니다.")


class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_public(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def http_get(url, data=None, headers=None):
    parts = urllib.parse.urlsplit(url)
    url = urllib.parse.urlunsplit(parts._replace(
        path=urllib.parse.quote(parts.path, safe="/%:@!$&'()*+,;=~-._"),
        query=urllib.parse.quote(parts.query, safe="/%:@!$&'()*+,;=~-._?"), fragment=""))
    check_public(url)
    req = urllib.request.Request(url, data=data, headers={
        "User-Agent": UA, "Accept-Language": "ko,en;q=0.8", **(headers or {})})
    try:
        with urllib.request.build_opener(SafeRedirect).open(req, timeout=20) as res:
            return res.read(3_000_000), res.headers.get("Content-Type", ""), res.geturl()
    except urllib.error.HTTPError as err:
        raise UserError(f"사이트가 요청을 거부했습니다({err.code}).")
    except (urllib.error.URLError, OSError) as err:
        raise UserError(f"연결하지 못했습니다: {getattr(err, 'reason', err)}")


class PageText(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "nav", "footer", "template", "iframe", "form"}
    BLOCK = {"p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "pre", "td", "th"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.title, self.skip, self.in_title = [], "", 0, False

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        elif tag == "title":
            self.in_title = True
        elif tag in self.BLOCK:
            self.out.append("\n")

    def handle_endtag(self, tag):
        if tag in self.SKIP:
            self.skip = max(0, self.skip - 1)
        elif tag == "title":
            self.in_title = False
        elif tag in self.BLOCK:
            self.out.append("\n")

    def handle_data(self, data):
        if self.in_title:
            self.title += data
        elif not self.skip:
            self.out.append(data)

    def text(self):
        lines = (" ".join(line.split()) for line in "".join(self.out).split("\n"))
        return "\n".join(line for line in lines if line)


def web_text(raw, ctype):
    found = re.search(r"charset=[\"']?([\w-]+)", ctype) or re.search(
        r"charset=[\"']?([\w-]+)", raw[:3000].decode("ascii", "ignore"))
    try:
        return raw.decode(found.group(1) if found else "utf-8", "replace")
    except LookupError:
        return raw.decode("utf-8", "replace")


def strip_tags(value):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", "", value)).split())


def real_link(href):
    href = html.unescape(href)
    if href.startswith("//"):
        href = "https:" + href
    query = urllib.parse.parse_qs(urllib.parse.urlsplit(href).query)
    return query["uddg"][0] if "uddg" in query else href


def parse_ddg(page):
    results = []
    links = list(re.finditer(r"<a\b([^>]*class=[\"'][^\"']*result(?:__a|-link)[^\"']*[\"'][^>]*)>(.*?)</a>", page, re.S))
    for i, link in enumerate(links):
        href = re.search(r"href=[\"']([^\"']+)", link.group(1))
        if not href or "duckduckgo.com/y.js" in href.group(1):
            continue
        tail = page[link.end():links[i + 1].start() if i + 1 < len(links) else len(page)]
        snip = re.search(r"class=[\"']result(?:__|-)snippet[^>]*>(.*?)</(?:a|td|div)>", tail, re.S)
        url = real_link(href.group(1))
        if url.startswith("http"):
            results.append({"title": strip_tags(link.group(2)), "url": url,
                            "content": strip_tags(snip.group(1)) if snip else ""})
    return results


def ollama_web(kind, body, key):
    raw, _, _ = http_get(f"https://ollama.com/api/{kind}", json.dumps(body).encode(),
                         {"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    return json.loads(raw)


def tool_web_search(args):
    query = str(args.get("query") or "").strip()
    if not query:
        raise UserError("검색어가 비어 있습니다.")
    key = read_json(DATA / "settings.json", {}).get("ollamaKey")
    results, problem = [], None
    if key:
        found = ollama_web("web_search", {"query": query, "max_results": 6}, key).get("results", [])
        results = [{"title": r.get("title") or r.get("url"), "url": r.get("url"),
                    "content": (r.get("content") or "")[:700]} for r in found if r.get("url")]
    else:
        for base in ("https://html.duckduckgo.com/html/", "https://lite.duckduckgo.com/lite/"):
            try:
                raw, ctype, _ = http_get(base, urllib.parse.urlencode({"q": query, "kl": "kr-kr"}).encode())
                results = parse_ddg(web_text(raw, ctype))
            except UserError as err:
                problem = err
            if results:
                break
        if not results:
            raise UserError(f"검색 결과를 받지 못했습니다. {problem or '검색 사이트가 잠시 막았거나 결과가 없습니다.'}")
    results = results[:6]
    text = "\n\n".join(f"[{i}] {r['title']}\n{r['url']}\n{r['content']}" for i, r in enumerate(results, 1))
    return {"text": text or "결과가 없습니다.", "links": [{"title": r["title"], "url": r["url"]} for r in results]}


def tool_open_page(args):
    url = str(args.get("url") or "").strip()
    raw, ctype, final = http_get(url)
    if ctype and not re.search(r"text|html|json|xml", ctype):
        raise UserError("글로 읽을 수 없는 형식의 페이지입니다.")
    text, title = web_text(raw, ctype), final
    if "html" in ctype or "<html" in text[:2000].lower():
        page = PageText()
        page.feed(text)
        text, title = page.text(), page.title.strip() or final
    return {"text": f"{title}\n{final}\n\n{text[:30000]}", "links": [{"title": title, "url": final}]}


def run_tool(body):
    name, args = body.get("name"), body.get("args") or {}
    if not isinstance(args, dict):
        raise UserError("도구 인자가 올바르지 않습니다.")
    if name == "web_search":
        return tool_web_search(args)
    if name == "open_page":
        return tool_open_page(args)
    root = workspace(body.get("root"))
    if name in ("write_file", "edit_file"):
        if body.get("preview"):
            return {"diff": plan_change(root, name, args)[3]}
        with LOCK:
            return apply_change(root, name, args)
    if name == "run_command":
        return tool_run_command(root, args, str(body.get("runId")))
    tools = {"list_files": tool_list_files, "read_file": tool_read_file, "search_files": tool_search_files}
    if name not in tools:
        raise UserError(f"없는 도구입니다: {name}")
    return tools[name](root, args)


# ---------- 시스템 ----------
def system_info():
    gpu = None
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=8, creationflags=NO_WINDOW).stdout.strip()
        if out:
            name, memory = out.splitlines()[0].rsplit(",", 1)
            gpu = {"name": name.strip(), "gb": round(int(memory) / 1024, 1)}
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    return {"gpu": gpu, "windows": WINDOWS}


def ollama_up():
    try:
        with socket.create_connection(("127.0.0.1", 11434), 0.5):
            return True
    except OSError:
        return False


def start_ollama():
    # 다른 모델을 쓰므로 먼저 켜 둔 Qwen4를 내립니다. 답변 중이면 건드리지 않고 기록만 남깁니다.
    if strata_health() and not STRATA["active"]:
        try:
            stop_strata()
        except UserError as err:
            wlog("Ollama를 켜며 Qwen4를 끄지 못함:", err)
    if ollama_up():
        return {"ok": True}
    exe = shutil.which("ollama")
    local = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Ollama" / "ollama.exe"
    if not exe and local.is_file():
        exe = str(local)
    if not exe:
        raise UserError("Ollama가 설치되어 있지 않습니다. https://ollama.com/download 에서 설치해 주세요.")
    subprocess.Popen([exe, "serve"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
    for _ in range(40):
        if ollama_up():
            return {"ok": True}
        time.sleep(0.5)
    raise UserError("Ollama를 켜지 못했습니다. Ollama 앱을 직접 실행해 주세요.")


# ---------- 추가 엔진: Strata(Qwen4)와 그림 그리기 ----------
# data/engines.json에 적힌 것만 사용합니다. 그래픽 메모리가 작아 한 번에 하나만 올립니다.
GPU = threading.RLock()
STRATA = {"proc": None, "active": 0, "starting": False}


def engines():
    return read_json(DATA / "engines.json", {})


def image_engines():
    """그림 모델 목록입니다. 예전 설정의 image 하나도 읽습니다."""
    conf = engines()
    old = [{"id": "qwen-image", **conf["image"]}] if conf.get("image") else []
    return conf.get("images") or old


def loras(conf):
    """학습한 캐릭터와 그림체입니다. 이름, 종류, 부르는 말은 옆의 json에서 읽습니다."""
    out = []
    folder = Path(conf["lora_dir"]) if conf.get("lora_dir") else None
    for path in sorted(folder.glob("*.safetensors")) if folder and folder.is_dir() else []:
        try:
            info = json.loads(path.with_suffix(".json").read_text("utf-8"))
        except (OSError, ValueError):
            info = {}
        out.append({"id": path.stem, "name": info.get("name") or path.stem, "kind": info.get("kind") or "기타",
                    "trigger": info.get("trigger") or "", "strength": info.get("strength") or 1})
    return out


def local_json(url, body=None, timeout=5):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=timeout) as res:
        return json.loads(res.read())


def strata_health():
    conf = engines().get("strata")
    if not conf:
        return None
    try:
        # 꺼져 있으면 Windows는 연결 거절까지 2초쯤 걸리므로 포트부터 짧게 확인합니다.
        at = urllib.parse.urlsplit(conf["url"])
        socket.create_connection((at.hostname, at.port), 0.3).close()
        return local_json(conf["url"] + "/health", timeout=2)
    except (OSError, ValueError):
        return None


def engine_state():
    conf, out = engines(), {}
    if conf.get("strata"):
        health = strata_health()
        out["strata"] = {"name": conf["strata"].get("name", "Qwen4"), "size": conf["strata"].get("size", 0),
                         "uncensored": bool(conf["strata"].get("uncensored")),
                         "vision": bool(health.get("images") if health else conf["strata"].get("vision")),
                         "context": (health or {}).get("max_context") or conf["strata"].get("context", 32768),
                         "running": bool(health and health.get("loaded"))}
    out["images"] = [{**{k: item.get(k) for k in ("id", "name", "size", "uncensored", "note", "translate", "styles")}, "loras": loras(item), "trainable": bool(item.get("lora_dir"))}
                     for item in image_engines()]
    out["train"] = (TRAIN / "train.json").is_file()
    return out


def unload_ollama(keep=None):
    """Ollama가 올려 둔 모델을 그래픽 메모리에서 내립니다. keep은 남길 모델 이름."""
    left = lambda: [item for item in local_json(OLLAMA + "/api/ps").get("models", [])
                    if not (keep and item["name"] == keep)]
    try:
        for model in left():
            local_json(OLLAMA + "/api/generate", {"model": model["name"], "keep_alive": 0}, 30)
        for _ in range(20):
            if not left():
                return
            time.sleep(0.5)
    except (OSError, ValueError):
        pass


def wlog(*parts):
    """왜 실패했는지 남기는 기록입니다. data/app.log에 붙여 씁니다."""
    try:
        with open(DATA / "app.log", "a", encoding="utf-8") as handle:
            handle.write(time.strftime("%Y-%m-%d %H:%M:%S ") + " ".join(str(part) for part in parts) + "\n")
    except OSError:
        pass


def port_pids(url):
    """그 주소를 점유한 프로세스 번호입니다."""
    try:
        port = urllib.parse.urlsplit(url).port
        found = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True,
                               encoding="utf-8", errors="replace", timeout=5).stdout
        return sorted({line.split()[-1] for line in found.splitlines() if f":{port}" in line and "LISTENING" in line})
    except (OSError, ValueError, IndexError, subprocess.SubprocessError):
        return []


def process_name(pid):
    try:
        table = subprocess.run(["tasklist", "/fi", f"PID eq {pid}", "/fo", "csv", "/nh"],
                               capture_output=True, encoding="utf-8", errors="replace", timeout=5).stdout
        return table.split(",")[0].strip('"') or "?"
    except (OSError, IndexError, subprocess.SubprocessError):
        return "?"


def port_owner(url):
    """로그와 오류 메시지에 쓸 'PID 번호 이름' 목록입니다."""
    return ", ".join(f"PID {pid} {process_name(pid)}" for pid in port_pids(url)) or "알 수 없음"


def kill_quietly(command):
    try:
        subprocess.run(command, capture_output=True, encoding="utf-8", errors="replace", timeout=30)
    except (OSError, subprocess.SubprocessError):
        pass


def stop_strata():
    """Qwen4를 끕니다. 앱이 켠 것이든 앱 밖에서 켠 것이든 함께 내립니다."""
    if STRATA["active"]:
        raise UserError("Qwen4가 답변 중입니다. 끝난 뒤 다시 시도해 주세요.")
    proc = STRATA["proc"]
    if proc and proc.poll() is None:
        kill_tree(proc)
        proc.wait(20)
        STRATA["proc"] = None
        for _ in range(20):
            if not strata_health():
                return
            time.sleep(0.5)
    if strata_health():
        # 앱 밖에서 켠 것까지 접습니다. 포트 주인이 strata.exe까지 데리고 끝나므로 트리째 종료합니다.
        url = engines()["strata"]["url"]
        for pid in port_pids(url):
            wlog("앱 밖 Qwen4 종료:", pid, process_name(pid))
            kill_quietly(["taskkill", "/PID", pid, "/T", "/F"])
        for _ in range(40):
            if not strata_health():
                return
            time.sleep(0.5)
        # 트리에 안 걸린 백엔드가 남아 있으면 이름으로 끝냅니다.
        wlog("앱 밖 Qwen4가 남아 있어 strata.exe를 이름으로 종료")
        kill_quietly(["taskkill", "/IM", "strata.exe", "/F"])
        for _ in range(20):
            if not strata_health():
                return
            time.sleep(0.5)
        raise UserError(f"Qwen4를 끄지 못했습니다({port_owner(url)}). 창을 직접 닫아 주세요.\n기록: data/app.log")


def start_strata():
    conf = engines().get("strata")
    if not conf:
        raise UserError("Qwen4가 설치되어 있지 않습니다.")
    with GPU:
        check_training()
        health = strata_health()
        if health and health.get("loaded"):
            return engine_state()["strata"]
        if not STRATA["proc"] or STRATA["proc"].poll() is not None:
            unload_ollama()
            log = open(DATA / "strata.log", "wb")
            extra = {"creationflags": NO_WINDOW} if WINDOWS else {"start_new_session": True}
            try:
                STRATA["proc"] = subprocess.Popen(conf["command"], cwd=conf.get("cwd"), stdin=subprocess.DEVNULL,
                                                  env={**os.environ, **conf.get("env", {})},
                                                  stdout=log, stderr=subprocess.STDOUT, **extra)
            except OSError as err:
                raise UserError(f"Qwen4를 켜지 못했습니다: {err}")
            finally:
                log.close()
        for _ in range(300):
            health = strata_health()
            if health and health.get("loaded"):
                return engine_state()["strata"]
            if STRATA["proc"].poll() is not None:
                break
            time.sleep(1)
        else:
            kill_tree(STRATA["proc"])
        STRATA["proc"] = None
        tail = (DATA / "strata.log").read_bytes()[-600:].decode("utf-8", "replace").strip()
        wlog("Qwen4 시작 실패:", port_owner(conf["url"]), "|", tail[-300:])
        raise UserError(f"Qwen4를 켜지 못했습니다. 다른 프로그램을 닫아 메모리를 비운 뒤 다시 시도해 주세요.\n{tail}")


def as_ratio(value, low, high, default):
    try:
        return max(low, min(high, float(value)))
    except (TypeError, ValueError):
        return default


def data_picture(value):
    """data: 주소로 받은 PNG를 바이트로 바꿉니다."""
    raw = base64.b64decode(str(value).partition(",")[2] or "")
    if not raw.startswith(b"\x89PNG"):
        raise UserError("PNG 그림이 아닙니다.")
    return raw


def save_picture(folder, name, value):
    path = Path(folder) / name
    path.write_bytes(data_picture(value))
    return str(path)


def draw(body, send):
    """그림을 그리며 진행 상황을 send로 보냅니다. 한 번에 한 장, sd-cli 프로세스 하나를 씁니다."""
    conf = next((item for item in image_engines() if item["id"] == body.get("engine")), None)
    if not conf:
        raise UserError("그림 모델이 설치되어 있지 않습니다.")
    steps = as_int(conf.get("steps"), 8)
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise UserError("그릴 내용을 입력해 주세요.")
    width, height = (max(256, min(2048, as_int(body.get(k), 1024) // 32 * 32)) for k in ("width", "height"))
    seed = as_int(body.get("seed"), secrets.randbelow(2 ** 31))
    run_id = str(body.get("runId"))
    style = next((item.get("tags", "") for item in conf.get("styles") or [] if item.get("name") == body.get("style")), "")
    # 만화 창은 { id: 세기 }로 보내고, 부르는 말도 인물 설명 옆에 직접 넣어 보냅니다.
    comic, picked = bool(body.get("comic")), body.get("loras") or []
    chosen = [{**item, "strength": as_ratio(picked[item["id"]], 0, 2, 1) if isinstance(picked, dict) else item["strength"]}
              for item in loras(conf) if item["id"] in picked]
    prompt = conf.get("prefix", "") + style + "".join(item["trigger"] + ", " for item in chosen if item["trigger"] and not comic) + prompt
    tags, lora_dir = "".join(f"<lora:{item['id']}:{item['strength']}>" for item in chosen), conf.get("lora_dir")
    if body.get("checkpoint"):
        # 학습 단계 비교: 아직 고르지 않은 중간 결과로 그려 봅니다.
        test = body["checkpoint"]
        path = checkpoint_path(test.get("word"), test.get("file"))
        tags, lora_dir = f"<lora:{path.stem}:{as_ratio(test.get('strength'), 0.3, 1.5, 1)}>", str(path.parent)
        steps = max(4, min(20, as_int(test.get("steps"), steps)))
    began = time.monotonic()
    send({"stage": "준비 중"})
    with GPU, tempfile.TemporaryDirectory() as work:
        check_training()
        stop_strata()
        unload_ollama()
        (Path(work) / "prompt.txt").write_bytes((prompt + tags).encode("utf-8"))
        out = Path(work) / "out.png"
        command = [conf["exe"], "--diffusion-model", conf["diffusion_model"], "--vae", conf["vae"],
                   "--llm", conf["llm"], "--prompt-file", str(Path(work) / "prompt.txt"), "--steps", str(steps),
                   "--cfg-scale", "1.0", "--sampling-method", "euler",
                   "-W", str(width), "-H", str(height), "-s", str(seed), "-o", str(out), *conf.get("args", [])]
        if tags:
            command += ["--lora-model-dir", lora_dir]
        if body.get("init"):
            # 밑그림에서 시작하면 앞 단계를 건너뛰므로, 실제로 그리는 횟수가 줄지 않게 늘려 잡습니다.
            strength = as_ratio(body.get("strength"), 0.1, 1, 0.75)
            command[command.index("--steps") + 1] = str(min(40, math.ceil(steps / strength)))
            command += ["--init-img", save_picture(work, "init.png", body["init"]), "--strength", str(strength)]
            if body.get("mask"):
                command += ["--mask", save_picture(work, "mask.png", body["mask"])]
        for i, ref in enumerate((body.get("refs") or [])[:3]):
            command += ["--ref-image", save_picture(work, f"ref{i}.png", ref)]
        extra = {"creationflags": NO_WINDOW} if WINDOWS else {"start_new_session": True}
        proc = subprocess.Popen(command, cwd=work, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, **extra)
        RUNNING[run_id] = proc
        try:
            send({"stage": "모델을 불러오는 중"})
            tail, line = [], b""
            while chunk := proc.stdout.read1(4096):
                parts = re.split(rb"[\r\n]", line + chunk)
                line = parts.pop()
                for part in parts:
                    text = part.decode("utf-8", "replace").strip()
                    if text:
                        tail = tail[-14:] + [text]
                    step = re.search(r"\b(\d+)/(\d+)\b.*(?:s/it|it/s)", text)
                    if step:
                        send({"stage": "그리는 중", "step": int(step.group(1)), "steps": int(step.group(2))})
            code = proc.wait()
        except OSError:
            # 창이 닫히거나 중지를 눌러 연결이 끊긴 경우입니다.
            raise
        finally:
            kill_tree(proc)
            RUNNING.pop(run_id, None)
        if code or not out.is_file():
            (DATA / "image.log").write_text("\n".join(tail), "utf-8")
            wlog(f"그림 실패: {conf.get('name')} 코드 {code}", " | ", " / ".join(tail[-4:]))
            raise UserError("그림을 그리지 못했습니다.\n" + "\n".join(tail[-4:]) + "\n기록: data/app.log")
        raw = out.read_bytes()
    done = {"prompt": prompt, "seed": seed, "width": width, "height": height, "seconds": round(time.monotonic() - began, 1)}
    if body.get("temp"):
        done["src"] = "data:image/png;base64," + base64.b64encode(raw).decode()
    elif comic:
        done["src"] = comic_image(raw)
    else:
        name = secrets.token_hex(16) + ".png"
        IMAGES.mkdir(parents=True, exist_ok=True)
        (IMAGES / name).write_bytes(raw)
        done["src"] = "/images/" + name
    send({"done": done})


# ---------- 만화 ----------
# 작품은 data/comics/작품ID.json, 등장인물은 characters.json, 인물 폴더는 folders.json, 그림은 images 폴더에 둡니다.
COMIC_OTHER = ("characters", "folders")  # 작품이 아닌 파일
COMIC_SRC = re.compile(r"/comic-images/([0-9a-f]{32}\.png)")


def comic_image(raw):
    name = secrets.token_hex(16) + ".png"
    (COMICS / "images").mkdir(parents=True, exist_ok=True)
    (COMICS / "images" / name).write_bytes(raw)
    return "/comic-images/" + name


def comic_path(comic_id):
    if not ID_RE.match(comic_id) or comic_id in COMIC_OTHER:
        raise UserError("잘못된 작품 ID입니다.")
    return COMICS / f"{comic_id}.json"


def comic_list():
    out = []
    for path in COMICS.glob("*.json") if COMICS.is_dir() else []:
        if path.stem in COMIC_OTHER:
            continue
        try:
            item = read_json(path, {})
            out.append({"id": item["id"], "title": item.get("title"), "updated": item.get("updated") or 0,
                        "pages": len(item.get("pages") or []), "편": item.get("편") or 0})
        except (ValueError, KeyError, TypeError):
            print(f"읽을 수 없는 만화 파일을 건너뜁니다: {path.name}")
    return sorted(out, key=lambda item: -item["updated"])


def comic_delete(comic_id):
    """작품을 지우고, 다른 작품이나 등장인물이 쓰지 않는 그림도 함께 지웁니다."""
    path = comic_path(comic_id)
    with LOCK:
        if not path.is_file():
            return {"ok": True}
        mine = set(COMIC_SRC.findall(path.read_text("utf-8")))
        path.unlink()
        for other in COMICS.glob("*.json"):
            mine -= set(COMIC_SRC.findall(other.read_text("utf-8")))
        for name in mine:
            (COMICS / "images" / name).unlink(missing_ok=True)
    return {"ok": True}


def find_krita():
    """설치판, 압축을 푼 휴대용, 스팀판 Krita를 찾습니다."""
    places = [os.environ.get("QWEN_CHAT_KRITA"), shutil.which("krita")]
    if WINDOWS:
        import winreg
        for root in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
            for key, value, tail in ((r"Software\Krita", "InstallLocation", r"bin\krita.exe"),
                                     (r"Software\Microsoft\Windows\CurrentVersion\App Paths\krita.exe", "", "")):
                try:
                    with winreg.OpenKey(root, key, 0, winreg.KEY_READ | winreg.KEY_WOW64_64KEY) as item:
                        found = str(winreg.QueryValueEx(item, value)[0]).strip('"')
                        places.append(os.path.join(found, tail) if tail else found)
                except OSError:
                    pass
        folders = [Path.home() / "Downloads", Path.home() / "Desktop"]
        for drive in "CDEFGH":
            folders += [Path(f"{drive}:/"), Path(f"{drive}:/Program Files"),
                        Path(f"{drive}:/SteamLibrary/steamapps/common"), Path(f"{drive}:/Program Files (x86)/Steam/steamapps/common")]
        for folder in folders:
            for shape in ("krita*/bin/krita.exe", "krita*/*/bin/krita.exe"):
                try:
                    places += sorted(folder.glob(shape), reverse=True)
                except OSError:
                    pass
    for place in places:
        if place and Path(place).is_file():
            return str(place)
    raise UserError("Krita를 찾지 못했습니다. krita.org에서 설치한 뒤 다시 눌러 주세요.")


def launch(command):
    """다른 프로그램을 따로 켭니다. 이 앱의 DLL 폴더가 섞이지 않게 하는 일은 main에서 합니다."""
    subprocess.Popen(command, cwd=str(Path(command[0]).parent), stdin=subprocess.DEVNULL,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def krita_files(link):
    """같은 이름의 png와 kra 가운데 최근에 저장한 것부터 돌려줍니다."""
    if not isinstance(link, str) or not ID_RE.match(link):
        raise UserError("잘못된 Krita 연결입니다.")
    found = []
    for end in (".png", ".kra"):
        path = COMICS / "krita" / (link + end)
        if path.is_file():
            found.append((path.stat().st_mtime_ns, path))
    return sorted(found, reverse=True)


def krita_open(body):
    link = body.get("id")
    files, folder, program = krita_files(link), COMICS / "krita", find_krita()
    if files:
        path = next((p for _, p in files if p.suffix == ".kra"), files[0][1])  # 레이어가 남은 파일을 먼저 엽니다.
    else:
        if body.get("src"):
            found = COMIC_SRC.fullmatch(str(body["src"]))
            if not found or not (COMICS / "images" / found[1]).is_file():
                raise UserError("그림 파일을 찾을 수 없습니다.")
            raw = (COMICS / "images" / found[1]).read_bytes()
        else:
            raw = data_picture(body.get("data"))
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{link}.png"
        path.write_bytes(raw)
        (folder / f"{link}.seen").write_text(str(path.stat().st_mtime_ns), "utf-8")
    launch([program, str(path)])
    return {"ok": True}


def krita_check(ids):
    """지난번에 받은 뒤 Krita에서 다시 저장한 그림만 돌려줍니다."""
    saved = []
    with LOCK:
        for link in ids if isinstance(ids, list) else []:
            files = krita_files(link)
            if not files:
                continue
            stamp, path = files[0]
            seen = COMICS / "krita" / f"{link}.seen"
            # 쓰는 중인 파일은 다음 번에 읽습니다.
            if (seen.is_file() and seen.read_text("utf-8") == str(stamp)) or time.time() - stamp / 1e9 < 1:
                continue
            try:
                if path.suffix == ".kra":
                    with zipfile.ZipFile(path) as pack:
                        raw = pack.read("mergedimage.png")
                else:
                    raw = path.read_bytes()
            except (OSError, KeyError, zipfile.BadZipFile):
                continue
            if not raw.startswith(b"\x89PNG") or b"IEND" not in raw[-16:]:
                continue
            saved.append({"id": link, "src": comic_image(raw)})
            seen.write_text(str(stamp), "utf-8")
    return {"saved": saved}


def tray_api(call, body):
    if call == ("GET", "tray"):
        return {"on": TRAY.on}
    text = str(body.get("text") or "")[:200]
    if call == ("POST", "tray/tip"):
        TRAY.tip(text)
    elif call == ("POST", "tray/notify"):
        TRAY.notify(text)
    elif call == ("POST", "tray/hide"):
        if not TRAY.hide(str(body.get("title") or "")):
            raise UserError("이 창은 숨길 수 없습니다. 크롬 탭이 아니라 큐쳇에서 연 창에서 눌러 주세요.")
    else:
        raise UserError("없는 기능입니다.")
    return {"ok": True}


def comic_merge(path, body):
    """바뀐 것과 지운 것만 받아 합칩니다. 통째로 받으면 다른 창에서 더한 인물이 사라집니다."""
    new, gone = body.get("set"), body.get("del")
    if not isinstance(new, list) or not isinstance(gone, list) or not all(isinstance(x, dict) and x.get("id") for x in new):
        raise UserError("저장할 형식이 올바르지 않습니다. 만화 창을 닫고 다시 열어 주세요.")
    with LOCK:
        old = read_json(path, [])
        fresh, known = {x["id"]: x for x in new}, {x["id"] for x in old}
        out = [fresh.get(x["id"], x) for x in old if x["id"] not in gone]
        added = [x for x in new if x["id"] not in known]
        out = added + out if path.stem == "characters" else out + added  # 새 인물은 앞에, 새 폴더는 뒤에 놓습니다.
        if new or gone:
            write_json(path, out)
    return {"list": out}


def comic_api(call, body):
    method, parts = call[0], call[1].split("/")
    if call == ("GET", "comic"):
        return {"list": comic_list(), "characters": read_json(COMICS / "characters.json", []),
                "folders": read_json(COMICS / "folders.json", [])}
    if call in (("PUT", "comic/characters"), ("PUT", "comic/folders")):
        return comic_merge(COMICS / f"{parts[1]}.json", body)
    if call == ("POST", "comic/image"):
        return {"src": comic_image(data_picture(body.get("data")))}
    if call == ("POST", "comic/krita/open"):
        return krita_open(body)
    if call == ("POST", "comic/krita/check"):
        return krita_check(body.get("ids"))
    if len(parts) == 3 and parts[1] == "work":
        path = comic_path(parts[2])
        if method == "GET":
            work = read_json(path, None)
            if work is None:
                raise UserError("작품을 찾을 수 없습니다.")
            return work
        if method == "PUT":
            if body.get("id") != parts[2]:
                raise UserError("작품 ID가 맞지 않습니다.")
            write_json(path, body)
            return {"ok": True}
        if method == "DELETE":
            return comic_delete(parts[2])
    raise UserError("없는 기능입니다.")


# ---------- 그림 학습 ----------
# 그림과 설명은 train/캐릭터/이름, 그림체/이름 폴더에 두고 실제 학습은 train.py가 합니다.
KINDS = {"캐릭터": "chr", "그림체": "sty"}
PICTURES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".bmp": "image/bmp"}
ASIDE = "빼 둔 그림"
JOB = {}


def check_training():
    if JOB.get("active"):
        raise UserError("그림 학습 창에서 작업 중이라 그래픽카드를 쓸 수 없습니다. 끝나거나 중지한 뒤 다시 시도해 주세요.")


def train_name(value):
    name = str(value or "").strip()
    if not name or len(name) > 60 or re.search(r'[<>:"/\\|?*\x00-\x1f]', name) or name.endswith(".") or name.startswith("."):
        raise UserError('이름에 \\ / : * ? " < > | 는 쓸 수 없고, 점으로 시작하거나 끝날 수 없습니다.')
    if re.fullmatch(r"(?i)(con|prn|aux|nul|com\d|lpt\d)(\..*)?", name):
        raise UserError("Windows에서 쓸 수 없는 이름입니다.")
    return name


def train_folder(args, must_exist=True):
    if args.get("kind") not in KINDS:
        raise UserError("캐릭터나 그림체를 골라 주세요.")
    folder = TRAIN / args["kind"] / train_name(args.get("name"))
    if must_exist and not folder.is_dir():
        raise UserError("없는 이름입니다. 새로 만들어 주세요.")
    return folder


def train_picture(args):
    path = train_folder(args) / train_name(args.get("file"))
    if path.suffix.lower() not in PICTURES or not path.is_file():
        raise UserError("그림을 찾을 수 없습니다.")
    return path


def trigger(kind, name):
    """train.py와 같은 규칙으로 만든 부르는 말입니다."""
    return f"{KINDS[kind]}_{hashlib.sha256(name.encode()).hexdigest()[:6]}"


def pictures(folder):
    return sorted(p for p in folder.iterdir() if p.suffix.lower() in PICTURES and p.is_file())


def train_conf():
    return json.loads((TRAIN / "train.json").read_text("utf-8"))


def checkpoints(word):
    """학습 도중에 남긴 결과입니다. 이름 끝의 번호가 단계이고, 번호가 없는 것이 마지막입니다."""
    conf = train_conf()
    folder, info, out = Path(conf["work"]) / word, {}, []
    try:
        info = json.loads((Path(conf["lora_dir"]) / f"{word}.json").read_text("utf-8"))
    except (OSError, ValueError):
        pass
    for path in folder.glob(f"{word}*.safetensors") if folder.is_dir() else []:
        step = re.fullmatch(rf"{word}(?:-(\d+))?\.safetensors", path.name)
        if step:
            out.append({"file": path.name, "step": int(step[1]) if step[1] else 0,
                        "used": path.name == info.get("from", f"{word}.safetensors")})
    out.sort(key=lambda item: item["step"] or 10 ** 9)
    return {"list": out, "strength": info.get("strength") or 1, "trigger": word}


def checkpoint_path(word, name):
    if not re.fullmatch(r"(chr|sty)_[0-9a-f]{6}", str(word)) or not re.fullmatch(rf"{word}(-\d+)?\.safetensors", str(name)):
        raise UserError("잘못된 학습 결과입니다.")
    path = Path(train_conf()["work"]) / word / name
    if not path.is_file():
        raise UserError("학습 결과 파일이 없습니다.")
    return path


def train_choose(body):
    """고른 단계를 그림 그리기에 쓰는 자리에 넣습니다."""
    name = train_name(body.get("name"))
    if body.get("kind") not in KINDS:
        raise UserError("캐릭터나 그림체를 골라 주세요.")
    word = trigger(body["kind"], name)
    source, folder = checkpoint_path(word, body.get("file")), Path(train_conf()["lora_dir"])
    if not GPU.acquire(blocking=False):
        raise UserError("그림을 그리는 중입니다. 끝난 뒤 다시 골라 주세요.")
    try:
        check_training()
        tmp = folder / f"{word}.tmp"
        shutil.copy2(source, tmp)
        os.replace(tmp, folder / f"{word}.safetensors")
        (folder / f"{word}.json").write_text(json.dumps(
            {"name": name, "kind": body["kind"], "trigger": word, "strength": round(as_ratio(body.get("strength"), 0.3, 1.5, 1), 2),
             "from": source.name}, ensure_ascii=False, indent=2), "utf-8")
    finally:
        GPU.release()
    return {"ok": True}


def train_state():
    if not (TRAIN / "train.json").is_file():
        raise UserError("학습 도구가 설치되어 있지 않습니다.")
    done, sets = Path(json.loads((TRAIN / "train.json").read_text("utf-8"))["lora_dir"]), []
    for kind in KINDS:
        for folder in sorted((TRAIN / kind).iterdir()) if (TRAIN / kind).is_dir() else []:
            if not folder.is_dir():
                continue
            word, items = trigger(kind, folder.name), []
            for path in pictures(folder):
                text = path.with_suffix(".txt")
                text = text.read_text("utf-8", "replace").strip() if text.is_file() else ""
                items.append({"file": path.name, "caption": text.removeprefix(word).lstrip(", ")})
            sets.append({"kind": kind, "name": folder.name, "images": items, "aside": len(pictures(folder / ASIDE)) if (folder / ASIDE).is_dir() else 0, "trained": (done / f"{word}.safetensors").is_file()})
    # 그림 폴더를 지웠어도 학습 결과가 남아 있으면 단계를 고르거나 이어서 학습할 수 있게 보여 줍니다.
    have = {(item["kind"], item["name"]) for item in sets}
    for path in sorted(done.glob("*.json")) if done.is_dir() else []:
        try:
            info = json.loads(path.read_text("utf-8"))
        except (OSError, ValueError):
            continue
        kind, name = info.get("kind"), str(info.get("name") or "")
        if kind in KINDS and name and (kind, name) not in have and path.stem == trigger(kind, name) and path.with_suffix(".safetensors").is_file():
            sets.append({"kind": kind, "name": name, "images": [], "trained": True})
    return {"sets": sets, "job": train_job()}


def train_job():
    return {k: v for k, v in JOB.items() if k != "proc"} or None


def train_add(body):
    """그림 하나를 폴더에 넣습니다. 같은 이름이 있으면 번호를 붙입니다."""
    folder, source = train_folder(body, False), Path(train_name(body.get("file")))
    if not folder.is_dir():
        if not (Path(train_conf()["lora_dir"]) / f"{trigger(body['kind'], folder.name)}.safetensors").is_file():
            raise UserError("없는 이름입니다. 새로 만들어 주세요.")
        folder.mkdir(parents=True)
    if source.suffix.lower() not in PICTURES:
        raise UserError(f"{source.name}: PNG, JPG, WEBP, BMP 그림만 넣을 수 있습니다.")
    raw = base64.b64decode(body.get("data") or "")
    if not raw.startswith((b"\x89PNG", b"\xff\xd8", b"BM")) and raw[8:12] != b"WEBP":
        raise UserError(f"{source.name}: 그림 파일이 아니거나 깨졌습니다.")
    with LOCK:
        # 설명 파일은 확장자만 바꾼 이름이라, 확장자가 달라도 이름이 겹치지 않게 합니다.
        used = {p.stem.casefold() for p in folder.iterdir()}
        stem, n = source.stem, 2
        while stem.casefold() in used:
            stem, n = f"{source.stem} ({n})", n + 1
        (folder / (stem + source.suffix.lower())).write_bytes(raw)
    return {"file": stem + source.suffix.lower()}


def train_aside(body):
    """그림과 설명을 학습에서 빼 두거나 되돌립니다. 지우지 않고 옆 폴더로 옮깁니다."""
    folder = train_folder(body)
    aside = folder / ASIDE
    source, target = (aside, folder) if body.get("back") else (folder, aside)
    names = [p.name for p in pictures(source)] if body.get("back") and source.is_dir() else [train_name(n) for n in body.get("files") or []]
    with LOCK:
        target.mkdir(exist_ok=True)
        for name in names:
            path = source / name
            if path.suffix.lower() not in PICTURES or not path.is_file():
                continue
            used, stem, n = {p.stem.casefold() for p in target.iterdir()}, path.stem, 2
            while stem.casefold() in used:
                stem, n = f"{path.stem} ({n})", n + 1
            for item in (path, path.with_suffix(".txt")):
                if item.is_file():
                    item.rename(target / (stem + item.suffix))
        if aside.is_dir() and not any(aside.iterdir()):
            aside.rmdir()
    return {"ok": True}


def train_caption(body):
    path, text = train_picture(body), " ".join(str(body.get("text") or "").split())
    if text:
        path.with_suffix(".txt").write_text(f"{trigger(body['kind'], path.parent.name)}, {text}\n", "utf-8")
    else:
        path.with_suffix(".txt").unlink(missing_ok=True)
    return {"ok": True}


def train_start(body):
    folder, only = train_folder(body), body.get("mode") == "caption"
    if not pictures(folder):
        raise UserError("먼저 그림을 넣어 주세요.")
    conf = json.loads((TRAIN / "train.json").read_text("utf-8"))
    if not GPU.acquire(blocking=False):
        raise UserError("그림을 그리거나 모델을 켜는 중입니다. 끝난 뒤 다시 시도해 주세요.")
    try:
        check_training()
        start_ollama()
        stop_strata()
        unload_ollama()
        command = [conf["python"], "-X", "utf8", "-u", str(TRAIN / "train.py"), "--kind", body["kind"], "--name", folder.name,
                   "--captions-only" if only else "--yes"]
        if not only:
            command += ["--careful"] * bool(body.get("careful")) + ["--resume"] * bool(body.get("resume"))
        extra = {"creationflags": NO_WINDOW} if WINDOWS else {"start_new_session": True}
        try:
            proc = subprocess.Popen(command, cwd=TRAIN, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                    stderr=subprocess.STDOUT, **extra)
        except OSError as err:
            raise UserError(f"학습 도구를 켜지 못했습니다: {err}")
        JOB.clear()
        JOB.update(active=True, proc=proc, kind=body["kind"], name=folder.name, mode="caption" if only else "train", stage="준비 중")
        RUNNING["train"] = proc  # 창을 모두 닫아도 끝날 때까지 앱이 꺼지지 않게 합니다.
        threading.Thread(target=train_watch, args=(proc,), daemon=True).start()
    finally:
        GPU.release()
    return train_job()


def train_watch(proc):
    """train.py의 출력을 읽어 진행 상황을 JOB에 적습니다."""
    tail, line = [], b""
    try:
        with open(DATA / "train.log", "wb") as log:
            while chunk := proc.stdout.read1(4096):
                log.write(chunk)
                log.flush()
                parts = re.split(rb"[\r\n]", line + chunk)
                line = parts.pop()
                for text in (part.decode("utf-8", "replace").strip() for part in parts):
                    if not text:
                        continue
                    tail = tail[-14:] + [text]
                    if found := re.search(r"설명 다는 중 (\d+)/(\d+)", text):
                        JOB.update(stage="설명 다는 중", step=int(found[1]), steps=int(found[2]), left="")
                    elif "학습을 시작합니다" in text:
                        JOB.update(stage="모델을 불러오는 중", step=0, steps=0)
                    elif found := re.search(r"^steps:.*?(\d+)/(\d+) \[[\d:]+<([\d:]+)", text):
                        JOB.update(stage="학습 중", step=int(found[1]), steps=int(found[2]), left=found[3])
        code = proc.wait()
        if JOB.get("stopped"):
            JOB.update(stage="중지했습니다")
        elif code:
            JOB.update(error="\n".join(tail[-4:]) or f"오류 코드 {code}")
        else:
            JOB.update(done=True)
    except OSError as err:
        kill_tree(proc)
        JOB.update(error=str(err))
    finally:
        RUNNING.pop("train", None)
        JOB.update(active=False)


def train_delete(body):
    """학습 결과, 학습에 쓴 그림과 설명, 중간 파일을 함께 지웁니다."""
    word = str(body.get("id") or "")
    if not word:
        if body.get("kind") not in KINDS:
            raise UserError("캐릭터나 그림체를 골라 주세요.")
        word = trigger(body["kind"], train_name(body.get("name")))
    if not re.fullmatch(r"(chr|sty)_[0-9a-f]{6}", word):
        raise UserError("이 앱에서 학습한 것만 지울 수 있습니다.")
    conf = json.loads((TRAIN / "train.json").read_text("utf-8"))
    if not GPU.acquire(blocking=False):
        raise UserError("그림을 그리거나 모델을 켜는 중입니다. 끝난 뒤 다시 시도해 주세요.")
    try:
        check_training()
        try:
            for end in (".safetensors", ".json"):
                (Path(conf["lora_dir"]) / (word + end)).unlink(missing_ok=True)
            folders = [folder for kind in KINDS if (TRAIN / kind).is_dir() for folder in (TRAIN / kind).iterdir()
                       if folder.is_dir() and trigger(kind, folder.name) == word]
            for folder in folders + [Path(conf["work"]) / word]:
                if folder.is_dir():
                    shutil.rmtree(folder)
            log = DATA / "train.log"
            if log.is_file() and word.encode() in log.read_bytes():
                log.unlink()
        except OSError as err:
            raise UserError(f"일부를 지우지 못했습니다. 파일을 연 프로그램을 닫고 다시 시도해 주세요: {err}")
    finally:
        GPU.release()
    return {"ok": True}


def train_api(call, query, body):
    if call == ("GET", "train"):
        return train_state()
    if call == ("GET", "train/job"):
        return train_job()
    if call == ("POST", "train/stop"):
        if JOB.get("active"):
            JOB["stopped"] = True
            kill_tree(JOB["proc"])
        return {"ok": True}
    if call == ("POST", "train/start"):
        return train_start(body)
    if call == ("GET", "train/steps"):
        if query.get("kind") not in KINDS:
            raise UserError("캐릭터나 그림체를 골라 주세요.")
        return checkpoints(trigger(query["kind"], train_name(query.get("name"))))
    if call == ("POST", "train/choose"):
        return train_choose(body)
    if call == ("POST", "train/delete"):
        return train_delete(body)
    # 학습 중인 폴더는 바꾸지 않습니다.
    if JOB.get("active") and (body.get("kind"), body.get("name")) == (JOB["kind"], JOB["name"]):
        raise UserError("작업 중인 그림은 바꿀 수 없습니다. 끝나거나 중지한 뒤 고쳐 주세요.")
    if call == ("POST", "train/new"):
        folder = train_folder(body, False)
        if folder.exists():
            raise UserError("같은 이름이 이미 있습니다.")
        folder.mkdir(parents=True)
        return {"name": folder.name}
    if call == ("POST", "train/add"):
        return train_add(body)
    if call == ("POST", "train/aside"):
        return train_aside(body)
    if call == ("POST", "train/caption"):
        return train_caption(body)
    if call == ("POST", "train/remove"):
        path = train_picture(body)
        path.with_suffix(".txt").unlink(missing_ok=True)
        path.unlink()
        return {"ok": True}
    raise UserError("없는 기능입니다.")


def drop_images(chat):
    """지운 대화의 그림 파일을 함께 지웁니다."""
    for node in (chat or {}).get("nodes", {}).values():
        for part in node.get("parts", []):
            name = str(part.get("src", "")).removeprefix("/images/")
            if part.get("type") == "image" and re.fullmatch(r"[0-9a-f]{32}\.png", name):
                (IMAGES / name).unlink(missing_ok=True)


def pick_folder():
    """tkinter는 주 스레드가 필요해 별도 프로세스에서 선택 창을 엽니다."""
    handle, name = tempfile.mkstemp(suffix=".txt")
    os.close(handle)
    out = Path(name)
    try:
        command = [sys.executable] + ([] if FROZEN else [str(Path(__file__).resolve())]) + ["--pick-folder", name]
        if subprocess.run(command, capture_output=True, creationflags=NO_WINDOW).returncode:
            raise UserError("폴더 선택 창을 열지 못했습니다. 경로를 직접 입력해 주세요.")
        path = out.read_text("utf-8")
        return {"path": str(Path(path)) if path else ""}
    finally:
        out.unlink(missing_ok=True)


def picker_window(out):
    import tkinter
    from tkinter import filedialog
    window = tkinter.Tk()
    window.withdraw()
    window.attributes("-topmost", True)
    Path(out).write_text(filedialog.askdirectory(parent=window) or "", "utf-8")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def reply(self, status, body, ctype="application/json; charset=utf-8"):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(body)

    def handle_request(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        raw = self.rfile.read(length)
        # 다른 웹사이트가 이 서버를 부르지 못하게 주소와 토큰을 확인합니다.
        if self.headers.get("Host") not in (f"127.0.0.1:{PORT}", f"localhost:{PORT}"):
            return self.reply(403, {"error": "허용되지 않은 주소입니다."})
        url = urllib.parse.urlsplit(self.path)
        path = urllib.parse.unquote(url.path)
        if not path.startswith("/api/"):
            return self.static(path) if self.command == "GET" else self.reply(405, {"error": "지원하지 않습니다."})
        if not secrets.compare_digest(self.headers.get("X-Token") or "", TOKEN):
            return self.reply(401, {"error": "서버가 다시 시작되었습니다. 새로고침해 주세요."})
        if path == "/api/live":
            return self.live()
        if path == "/api/strata/chat":
            return self.strata_chat(raw)
        if path == "/api/image":
            return self.image(raw)
        query = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
        if path == "/api/train/image":
            try:
                picture = train_picture(query)
                return self.reply(200, picture.read_bytes(), PICTURES[picture.suffix.lower()])
            except (UserError, OSError):
                return self.reply(404, {"error": "없습니다."})
        try:
            result = self.api(path[5:], query, json.loads(raw) if raw else {})
            self.reply(200, result)
        except UserError as err:
            self.reply(400, {"error": str(err)})
        except PermissionError as err:
            self.reply(400, {"error": f"권한이 없어 처리하지 못했습니다: {err.filename}"})
        except (OSError, ValueError) as err:
            self.reply(400, {"error": f"처리하지 못했습니다: {err}"})
        except Exception as err:  # 설정이 깨지거나 한 개발 실수가 연결을 죽이지 않게 합니다.
            print(f"예기치 못한 오류: {type(err).__name__}: {err}")
            self.reply(500, {"error": f"예기치 못한 오류가 났습니다: {err}"})

    do_GET = do_POST = do_PUT = do_DELETE = handle_request

    def live(self):
        """창이 열려 있는 동안 유지되는 연결입니다. 끊기면 창이 닫힌 것으로 봅니다."""
        self.close_connection = True
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        with LOCK:
            LIVE["windows"] += 1
        try:
            while True:
                self.wfile.write(b".")
                time.sleep(2)
        except OSError:
            pass
        finally:
            with LOCK:
                LIVE["windows"] -= 1
                LIVE["seen"] = time.monotonic()

    def begin_stream(self, ctype):
        self.close_connection = True
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()

    def strata_chat(self, raw):
        """Strata의 답변을 받는 대로 화면에 넘깁니다. 화면이 끊으면 Strata 쪽도 끊습니다."""
        conf = engines().get("strata")
        if not conf:
            return self.reply(400, {"error": "Qwen4가 설치되어 있지 않습니다."})
        with GPU, LOCK:
            STRATA["active"] += 1
        started = False
        try:
            req = urllib.request.Request(conf["url"] + "/v1/chat/completions", data=raw,
                                         headers={"Content-Type": "application/json"})
            with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=900) as res:
                self.begin_stream("text/event-stream")
                started = True
                while chunk := res.read1(65536):
                    self.wfile.write(chunk)
        except urllib.error.HTTPError as err:
            try:
                message = json.loads(err.read())["error"]
                message = message.get("message") if isinstance(message, dict) else message
            except (ValueError, KeyError, TypeError):
                message = f"Qwen4 오류 {err.code}"
            self.reply(400, {"error": str(message)})
        except (KeyError, TypeError) as err:  # engines.json에 url 같은 필수 값이 없을 때
            self.reply(400, {"error": f"Qwen4 설정이 올바르지 않습니다: {err}"})
        except OSError as err:
            if not started:
                self.reply(400, {"error": f"Qwen4와 연결이 끊겼습니다: {err}"})
        finally:
            with LOCK:
                STRATA["active"] -= 1

    def image(self, raw):
        self.begin_stream("application/x-ndjson")

        def send(item):
            self.wfile.write(json.dumps(item, ensure_ascii=False).encode("utf-8") + b"\n")

        try:
            draw(json.loads(raw), send)
        except UserError as err:
            send({"error": str(err)})
        except (OSError, ValueError, KeyError, TypeError) as err:
            try:
                send({"error": f"그림을 그리지 못했습니다: {err}"})
            except OSError:
                pass

    def static(self, path):
        if path.startswith("/images/"):
            name = path[8:]
            if not re.fullmatch(r"[0-9a-f]{32}\.png", name) or not (IMAGES / name).is_file():
                return self.reply(404, {"error": "없습니다."})
            return self.reply(200, (IMAGES / name).read_bytes(), "image/png")
        if path.startswith("/comic-images/"):
            found = COMIC_SRC.fullmatch(path)
            if not found or not (COMICS / "images" / found[1]).is_file():
                return self.reply(404, {"error": "없습니다."})
            return self.reply(200, (COMICS / "images" / found[1]).read_bytes(), "image/png")
        if path.startswith("/vendor/cmaps/"):
            try:
                with zipfile.ZipFile(WEB / "vendor" / "cmaps.zip") as pack:
                    return self.reply(200, pack.read(path.rsplit("/", 1)[1]), "application/octet-stream")
            except KeyError:
                return self.reply(404, {"error": "없습니다."})
        target = (WEB / (path.lstrip("/") or "index.html")).resolve()
        if WEB not in target.parents or not target.is_file():
            return self.reply(404, {"error": "없습니다."})
        body = target.read_bytes()
        if target.suffix == ".html":
            body = body.replace(b"__TOKEN__", TOKEN.encode())
        self.reply(200, body, MIME.get(target.suffix, "application/octet-stream"))

    def api(self, route, query, body):
        call = (self.command, route)
        if route.startswith("chat/"):
            path = chat_path(route[5:])
            if self.command == "GET":
                chat = read_json(path, None)
                if chat is None:
                    raise UserError("대화를 찾을 수 없습니다.")
                return chat
            if self.command == "PUT":
                if body.get("id") != route[5:]:
                    raise UserError("대화 ID가 맞지 않습니다.")
                with LOCK:
                    write_json(path, body)
                    META[body["id"]] = chat_meta(body)
                return {"ok": True}
            if self.command == "DELETE":
                with LOCK:
                    try:
                        drop_images(read_json(path, None))
                    except ValueError:
                        pass
                    path.unlink(missing_ok=True)
                    META.pop(route[5:], None)
                return {"ok": True}
        if route.split("/")[0] == "train":
            return train_api(call, query, body)
        if route.split("/")[0] == "tray":
            return tray_api(call, body)
        if route.split("/")[0] == "comic":
            return comic_api(call, body)
        if call == ("GET", "state"):
            return {"version": VERSION, "settings": read_json(DATA / "settings.json", {}), "chats": list(META.values()),
                    "projects": read_json(DATA / "projects.json", [])}
        if call == ("PUT", "settings"):
            write_json(DATA / "settings.json", body)
            return {"ok": True}
        if call == ("PUT", "projects"):
            write_json(DATA / "projects.json", body)
            return {"ok": True}
        if call == ("GET", "search"):
            return search_chats(query.get("q", "").strip())
        if call == ("GET", "files"):
            raw_root = query.get("root") or ""
            try:
                roots = workspace(json.loads(raw_root) if raw_root.startswith("[") else raw_root)
            except ValueError:
                roots = workspace(raw_root)
            needle, out = query.get("q", "").casefold(), []
            for root in roots:
                for path in walk(root):
                    name = rel(roots, path)
                    if needle in name.casefold():
                        out.append(name)
                        if len(out) >= 12:
                            return out
            return out
        if call == ("POST", "check-folder"):
            return {"path": str(workspace(body.get("path"))[0])}
        if call == ("POST", "pick-folder"):
            return pick_folder()
        if call == ("GET", "system"):
            return system_info()
        if call == ("GET", "engines"):
            return engine_state()
        if call == ("POST", "strata/start"):
            return start_strata()
        if call == ("POST", "gpu/ollama"):
            with GPU:
                check_training()
                if STRATA["proc"] or strata_health():
                    stop_strata()
                unload_ollama(body.get("model"))  # 방금 쓸 모델을 제외한 나머지는 내립니다.
            return {"ok": True}
        if call == ("POST", "ollama/start"):
            return start_ollama()
        if call == ("POST", "tool"):
            return run_tool(body)
        if call == ("POST", "kill"):
            proc = RUNNING.get(str(body.get("runId")))
            if proc:
                kill_tree(proc)
            return {"ok": True}
        if call == ("POST", "revert"):
            with LOCK:
                return revert(str(body.get("id")))
        raise UserError("없는 기능입니다.")


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = not WINDOWS


def open_window(url):
    if os.environ.get("QWEN_CHAT_NO_BROWSER"):
        return
    for base in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"):
        for exe in (r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe"):
            path = Path(os.environ.get(base, "")) / exe
            if WINDOWS and path.is_file():
                subprocess.Popen([str(path), f"--app={url}"])
                return
    webbrowser.open(url)


def exit_when_closed(server):
    """exe는 콘솔이 없으므로 모든 창이 닫히면 스스로 종료합니다."""
    while True:
        time.sleep(2)
        if TRAY.on and TRAY.stay:
            continue
        if not LIVE["windows"] and not RUNNING and not STRATA["active"] and time.monotonic() - LIVE["seen"] > 20:
            server.shutdown()
            return


def main():
    if sys.stdout and hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")  # 글자를 찍지 못해 꺼지는 일을 막습니다.
    if len(sys.argv) == 3 and sys.argv[1] == "--pick-folder":
        picker_window(sys.argv[2])
        return
    if FROZEN and WINDOWS:
        # exe에 든 DLL 경로가 실행하는 명령에 섞이지 않게 합니다.
        import ctypes
        ctypes.windll.kernel32.SetDllDirectoryW(None)
    url = f"http://127.0.0.1:{PORT}/"
    try:
        server = Server(("127.0.0.1", PORT), Handler)
    except OSError:
        print("이미 실행 중입니다. 창만 다시 엽니다.")
        open_window(url)
        return
    load_meta()
    print(f"큐쳇 실행 중: {url}\n이 창을 닫으면 종료됩니다.")
    if not ollama_up():
        def boot():
            try:
                start_ollama()
            except UserError as err:
                print(err)
        threading.Thread(target=boot, daemon=True).start()
    if FROZEN:
        threading.Thread(target=exit_when_closed, args=(server,), daemon=True).start()
    threading.Timer(0.5, open_window, [url]).start()
    TRAY.start(BASE / "icon.ico", DATA / "tray.json", open_window, url, lambda: bool(RUNNING or JOB.get("active")),
               lambda: LIVE["windows"], lambda: threading.Thread(target=server.shutdown, daemon=True).start())
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        TRAY.stop()
        # 그리던 중에 끝내면 sd-cli가 그래픽카드를 잡은 채 남으므로 함께 끕니다.
        for proc in list(RUNNING.values()):
            kill_tree(proc)
        if STRATA["proc"]:
            kill_tree(STRATA["proc"])
        if JOB.get("active"):
            kill_tree(JOB["proc"])


if __name__ == "__main__":
    main()
