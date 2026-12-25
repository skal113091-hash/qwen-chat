"""알림 영역(트레이) 아이콘입니다. Windows API만 쓰고, 문제가 생기면 트레이 없이 그대로 실행합니다."""
import json
import os
import threading
import time


class Tray:
    """on이 False면 모든 기능이 조용히 아무 일도 하지 않습니다."""

    def __init__(self):
        self.on = False
        self.stay = True          # 창을 모두 닫아도 트레이에 남을지
        self.hidden = []          # 숨긴 창
        self.text = ""
        self.hwnd = None

    def start(self, icon, config, open_window, url, busy, windows, quit_app):
        if os.name != "nt":
            return
        self.icon, self.config, self.url = icon, config, url
        self.open_window, self.busy, self.windows, self.quit_app = open_window, busy, windows, quit_app
        try:
            self.stay = bool(json.loads(config.read_text("utf-8")).get("stay", True))
        except (OSError, ValueError, AttributeError):
            pass
        ready = threading.Event()
        threading.Thread(target=self._run, args=(ready,), daemon=True).start()
        ready.wait(5)

    # ---------- Windows ----------
    def _setup(self):
        import ctypes
        from ctypes import wintypes as w
        self.c, self.w = ctypes, w
        lresult = ctypes.c_ssize_t
        self.WNDPROC = ctypes.WINFUNCTYPE(lresult, w.HWND, w.UINT, w.WPARAM, w.LPARAM)
        self.ENUMPROC = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)

        class WNDCLASS(ctypes.Structure):
            _fields_ = [("style", w.UINT), ("lpfnWndProc", self.WNDPROC), ("cbClsExtra", ctypes.c_int),
                        ("cbWndExtra", ctypes.c_int), ("hInstance", w.HINSTANCE), ("hIcon", w.HICON),
                        ("hCursor", w.HANDLE), ("hbrBackground", w.HBRUSH), ("lpszMenuName", w.LPCWSTR),
                        ("lpszClassName", w.LPCWSTR)]

        class NOTIFYICONDATA(ctypes.Structure):
            _fields_ = [("cbSize", w.DWORD), ("hWnd", w.HWND), ("uID", w.UINT), ("uFlags", w.UINT),
                        ("uCallbackMessage", w.UINT), ("hIcon", w.HICON), ("szTip", w.WCHAR * 128),
                        ("dwState", w.DWORD), ("dwStateMask", w.DWORD), ("szInfo", w.WCHAR * 256),
                        ("uVersion", w.UINT), ("szInfoTitle", w.WCHAR * 64), ("dwInfoFlags", w.DWORD),
                        ("guidItem", ctypes.c_ubyte * 16), ("hBalloonIcon", w.HICON)]

        self.WNDCLASS, self.NOTIFYICONDATA = WNDCLASS, NOTIFYICONDATA
        self.u = ctypes.WinDLL("user32", use_last_error=True)
        self.s = ctypes.WinDLL("shell32", use_last_error=True)
        self.k = ctypes.WinDLL("kernel32", use_last_error=True)
        p, i = ctypes.c_void_p, ctypes.c_int
        for lib, name, res, args in (
                (self.k, "GetModuleHandleW", w.HMODULE, [w.LPCWSTR]),
                (self.u, "RegisterClassW", w.ATOM, [p]),
                (self.u, "RegisterWindowMessageW", w.UINT, [w.LPCWSTR]),
                (self.u, "CreateWindowExW", w.HWND, [w.DWORD, w.LPCWSTR, w.LPCWSTR, w.DWORD, i, i, i, i, w.HWND, w.HMENU, w.HINSTANCE, p]),
                (self.u, "DefWindowProcW", lresult, [w.HWND, w.UINT, w.WPARAM, w.LPARAM]),
                (self.u, "GetMessageW", i, [p, w.HWND, w.UINT, w.UINT]),
                (self.u, "TranslateMessage", w.BOOL, [p]),
                (self.u, "DispatchMessageW", lresult, [p]),
                (self.u, "PostMessageW", w.BOOL, [w.HWND, w.UINT, w.WPARAM, w.LPARAM]),
                (self.u, "LoadImageW", w.HANDLE, [w.HINSTANCE, w.LPCWSTR, w.UINT, i, i, w.UINT]),
                (self.u, "LoadIconW", w.HICON, [w.HINSTANCE, p]),
                (self.u, "CreatePopupMenu", w.HMENU, []),
                (self.u, "AppendMenuW", w.BOOL, [w.HMENU, w.UINT, ctypes.c_size_t, w.LPCWSTR]),
                (self.u, "TrackPopupMenu", i, [w.HMENU, w.UINT, i, i, i, w.HWND, p]),
                (self.u, "DestroyMenu", w.BOOL, [w.HMENU]),
                (self.u, "GetCursorPos", w.BOOL, [p]),
                (self.u, "SetForegroundWindow", w.BOOL, [w.HWND]),
                (self.u, "ShowWindow", w.BOOL, [w.HWND, i]),
                (self.u, "IsWindow", w.BOOL, [w.HWND]),
                (self.u, "GetForegroundWindow", w.HWND, []),
                (self.u, "GetLastInputInfo", w.BOOL, [p]),
                (self.u, "GetWindowThreadProcessId", w.DWORD, [w.HWND, p]),
                (self.k, "GetTickCount", w.DWORD, []),
                (self.k, "OpenProcess", w.HANDLE, [w.DWORD, w.BOOL, w.DWORD]),
                (self.k, "QueryFullProcessImageNameW", w.BOOL, [w.HANDLE, w.DWORD, w.LPWSTR, p]),
                (self.k, "CloseHandle", w.BOOL, [w.HANDLE]),
                (self.u, "IsWindowVisible", w.BOOL, [w.HWND]),
                (self.u, "IsIconic", w.BOOL, [w.HWND]),
                (self.u, "EnumWindows", w.BOOL, [self.ENUMPROC, w.LPARAM]),
                (self.u, "GetWindowTextW", i, [w.HWND, w.LPWSTR, i]),
                (self.u, "GetClassNameW", i, [w.HWND, w.LPWSTR, i]),
                (self.u, "MessageBoxW", i, [w.HWND, w.LPCWSTR, w.LPCWSTR, w.UINT]),
                (self.s, "Shell_NotifyIconW", w.BOOL, [w.DWORD, p])):
            fn = getattr(lib, name)
            fn.restype, fn.argtypes = res, args

    def _run(self, ready):
        try:
            self._setup()
            c, w, u = self.c, self.w, self.u
            here = self.k.GetModuleHandleW(None)
            self.proc = self.WNDPROC(self._message)  # 지워지지 않게 붙들어 둡니다.
            kind = self.WNDCLASS(lpfnWndProc=self.proc, hInstance=here, lpszClassName="QwenChatTray")
            u.RegisterClassW(c.byref(kind))
            self.restarted = u.RegisterWindowMessageW("TaskbarCreated")
            self.hwnd = u.CreateWindowExW(0, "QwenChatTray", "Qwen Chat Tray", 0, 0, 0, 0, 0, None, None, here, None)
            if not self.hwnd:
                return
            self.image = u.LoadImageW(None, str(self.icon), 1, 0, 0, 0x10 | 0x40) or u.LoadIconW(None, 32512)
            self.on = self._icon(0)
            if self.on:
                # 지난번에 비정상으로 끝나 숨은 채 남은 창을 되살립니다.
                for hwnd, _ in self._find(lambda title: self._ours(title), shown=False):
                    u.ShowWindow(hwnd, 5)
                threading.Thread(target=self._watch, daemon=True).start()
        except Exception as err:  # 트레이가 없어도 앱은 써야 합니다.
            print(f"트레이를 켜지 못했습니다: {err}")
            self.on = False
            return
        finally:
            ready.set()
        msg = w.MSG()
        while u.GetMessageW(c.byref(msg), None, 0, 0) > 0:
            u.TranslateMessage(c.byref(msg))
            u.DispatchMessageW(c.byref(msg))

    def _icon(self, action, info=""):
        d = self.NOTIFYICONDATA()
        d.cbSize, d.hWnd, d.uID = self.c.sizeof(d), self.hwnd, 1
        d.uFlags = 1 | 2 | 4 | (0x10 if info else 0)
        d.uCallbackMessage, d.hIcon = 0x8001, self.image
        d.szTip = f"큐쳇\n{self.text}"[:120] if self.text else "큐쳇"
        if info:
            d.szInfo, d.szInfoTitle, d.dwInfoFlags = info[:250], "큐쳇", 1
        return bool(self.s.Shell_NotifyIconW(action, self.c.byref(d)))

    def _message(self, hwnd, msg, wparam, lparam):
        try:
            if msg == 0x8001:
                event = lparam & 0xFFFF
                if event in (0x0202, 0x0405):  # 왼쪽 클릭, 알림 클릭
                    self.show()
                elif event == 0x0205:
                    self._menu()
                return 0
            if msg == self.restarted:
                self._icon(0)
        except Exception as err:
            print(f"트레이 오류: {err}")
        return self.u.DefWindowProcW(hwnd, msg, wparam, lparam)

    def _menu(self):
        u, w = self.u, self.w
        menu, at = u.CreatePopupMenu(), w.POINT()
        if self.text:
            u.AppendMenuW(menu, 0x3, 9, self.text.replace("&", "&&"))
            u.AppendMenuW(menu, 0x800, 0, None)
        u.AppendMenuW(menu, 0, 1, "열기")
        u.AppendMenuW(menu, 0, 2, "새 큐쳇 창")
        u.AppendMenuW(menu, 0x800, 0, None)
        u.AppendMenuW(menu, 0x8 if self.stay else 0, 3, "창을 닫아도 트레이에 남기")
        u.AppendMenuW(menu, 0, 4, "종료")
        u.GetCursorPos(self.c.byref(at))
        u.SetForegroundWindow(self.hwnd)
        pick = u.TrackPopupMenu(menu, 0x100 | 0x80 | 0x2, at.x, at.y, 0, self.hwnd, None)
        u.PostMessageW(self.hwnd, 0, 0, 0)
        u.DestroyMenu(menu)
        self._pick(pick)

    def _pick(self, pick):
        if pick == 1:
            self.show()
        elif pick == 2:
            self.open_window(self.url)
        elif pick == 3:
            self.stay = not self.stay
            try:
                self.config.parent.mkdir(parents=True, exist_ok=True)
                self.config.write_text(json.dumps({"stay": self.stay}), "utf-8")
            except OSError:
                pass
        elif pick == 4:
            if self.busy() and self.u.MessageBoxW(None, "작업이 진행 중입니다. 중지하고 종료할까요?", "큐쳇", 0x4 | 0x30 | 0x40000) != 6:
                return
            self.restore()
            for hwnd, _ in self._find(self._ours):
                self.u.PostMessageW(hwnd, 0x10, 0, 0)
            time.sleep(1.2)  # 창이 마지막 저장을 끝낼 시간
            self.quit_app()

    # ---------- 앞 창 기록 ----------
    # 누르거나 치지 않았는데 큐쳇 창이 앞자리를 빼앗기면, 가져간 프로그램 이름만 data/focus.log에 남깁니다.
    def _idle(self):
        info = (self.w.DWORD * 2)(8, 0)
        self.u.GetLastInputInfo(self.c.byref(info))
        return (self.k.GetTickCount() - info[1]) & 0xFFFFFFFF

    def _who(self, hwnd):
        pid, kind, name, size = self.w.DWORD(), self.c.create_unicode_buffer(80), self.c.create_unicode_buffer(400), self.w.DWORD(400)
        self.u.GetClassNameW(hwnd, kind, 80)
        self.u.GetWindowThreadProcessId(hwnd, self.c.byref(pid))
        proc = self.k.OpenProcess(0x1000, False, pid.value)
        if proc:
            self.k.QueryFullProcessImageNameW(proc, 0, name, self.c.byref(size))
            self.k.CloseHandle(proc)
        return f"{os.path.basename(name.value) or '알 수 없음'} ({kind.value})"

    def _is_ours(self, hwnd):
        title = self.c.create_unicode_buffer(512)
        self.u.GetWindowTextW(hwnd, title, 512)
        return self._ours(title.value) or title.value.endswith(" - 크게 보기")

    def _look(self, was):
        """지금 앞 창이 큐쳇인지 돌려줍니다. 앞 창이 잠깐 없을 때는 이전 답을 그대로 둡니다."""
        hwnd = self.u.GetForegroundWindow()
        if not hwnd:
            return was
        ours = self._is_ours(hwnd)
        if was and not ours and self._idle() > 700:
            log = self.config.parent / "focus.log"
            old = log.read_text("utf-8").splitlines()[-199:] if log.is_file() else []
            log.write_text("\n".join(old + [f"{time.strftime('%Y-%m-%d %H:%M:%S')} {self._who(hwnd)}"]) + "\n", "utf-8")
        return ours

    def _watch(self):
        was = False
        while self.on:
            try:
                was = self._look(was)
            except Exception:
                was = False
            time.sleep(0.15)

    # ---------- 창 ----------
    @staticmethod
    def _ours(title):
        """주소창 없이 연 우리 창만 고릅니다. 보통 탭은 제목 끝에 브라우저 이름이 붙습니다."""
        return title.endswith(("큐쳇", " - 만화 만들기"))

    def _find(self, match, shown=True):
        out = []

        def each(hwnd, _):
            kind, title = self.c.create_unicode_buffer(64), self.c.create_unicode_buffer(512)
            if bool(self.u.IsWindowVisible(hwnd)) == shown:
                self.u.GetClassNameW(hwnd, kind, 64)
                if kind.value.startswith("Chrome_WidgetWin"):
                    self.u.GetWindowTextW(hwnd, title, 512)
                    if match(title.value):
                        out.append((hwnd, title.value))
            return True

        self.u.EnumWindows(self.ENUMPROC(each), 0)
        return out

    def hide(self, title):
        if not self.on or not title:
            return False
        found = self._find(lambda t: t == title)
        for hwnd, _ in found:
            self.u.ShowWindow(hwnd, 0)
            self.hidden.append(hwnd)
        return bool(found)

    def restore(self):
        back = [hwnd for hwnd in self.hidden if self.u.IsWindow(hwnd)]
        self.hidden = []
        for hwnd in back:
            self.u.ShowWindow(hwnd, 5)
        return back

    def show(self):
        """숨긴 창을 되돌리고, 없으면 열린 창을 앞으로 가져오거나 새로 엽니다."""
        back = self.restore() or [hwnd for hwnd, _ in self._find(self._ours)]
        for hwnd in reversed(back):
            if self.u.IsIconic(hwnd):
                self.u.ShowWindow(hwnd, 9)
            self.u.SetForegroundWindow(hwnd)
        if not back:
            self.open_window(self.url)

    # ---------- 서버에서 부르는 것 ----------
    def tip(self, text):
        self.text = text
        if self.on:
            self._icon(1)

    def notify(self, text):
        if self.on and text:
            self._icon(1, text)

    def stop(self):
        if self.on:
            self.on = False
            try:
                self.restore()
                self._icon(2)
            except OSError:
                pass


TRAY = Tray()
