#!/usr/bin/env python3
"""Compat check: runs real `pi -e .` in a PTY (no LLM calls) and asserts the masterplan renders.
Run after updating Pi: npm run smoke. Exit 0 = pass, 1 = fail."""
import codecs, json, os, pty, re, select, struct, fcntl, termios, signal, sys, tempfile, time

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
NEEDLE = os.environ.get("SMOKE_NEEDLE", "[ Sessions alt+o ]")  # override only to prove the check can fail


class Screen:
    """Minimal terminal emulator: cursor moves, erase, printable text. Enough for Pi's frames."""
    TOKEN = re.compile(r"\x1b\[([0-9;?<>]*)([A-Za-z])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Z0-9]|\x1b[=>78]|[\r\n\b]|[^\x1b\r\n\b]")

    def __init__(self, cols, rows):
        self.cols, self.rows = cols, rows
        self.g = [[" "] * cols for _ in range(rows)]
        self.r = self.c = 0
        self.pending = ""

    def feed(self, data):
        data = self.pending + data
        i = data.rfind("\x1b")  # an escape sequence may be split across reads: keep the unfinished tail
        self.pending = data[i:] if i >= 0 and i > len(data) - 4096 and not self.TOKEN.fullmatch(data[i:]) and not re.fullmatch(r"\x1b\[[0-9;?<>]*[A-Za-z]", data[i:]) else ""
        if self.pending: data = data[:i]
        for m in self.TOKEN.finditer(data):
            t = m.group(0)
            if m.group(2):
                self.csi(m.group(1), m.group(2))
            elif t == "\r": self.c = 0
            elif t == "\n": self.lf()
            elif t == "\b": self.c = max(0, self.c - 1)
            elif t[0] != "\x1b" and t >= " ":
                if self.c >= self.cols: self.c = 0; self.lf()
                self.g[self.r][self.c] = t
                self.c += 1

    def lf(self):
        if self.r == self.rows - 1:
            self.g.pop(0); self.g.append([" "] * self.cols)
        else:
            self.r += 1

    def csi(self, p, f):
        if p[:1] in "?<>": return
        n = [int(x) if x else 0 for x in p.split(";")] if p else []
        a = n[0] if n and n[0] else 1
        if f in "Hf":
            self.r = min(self.rows - 1, (a or 1) - 1); self.c = min(self.cols - 1, (n[1] if len(n) > 1 and n[1] else 1) - 1)
        elif f == "A": self.r = max(0, self.r - a)
        elif f == "B": self.r = min(self.rows - 1, self.r + a)
        elif f == "C": self.c = min(self.cols - 1, self.c + a)
        elif f == "D": self.c = max(0, self.c - a)
        elif f == "G": self.c = min(self.cols - 1, a - 1)
        elif f == "d": self.r = min(self.rows - 1, a - 1)
        elif f == "K":
            m = n[0] if n else 0
            lo, hi = (self.c, self.cols) if m == 0 else (0, self.c + 1) if m == 1 else (0, self.cols)
            for i in range(lo, hi): self.g[self.r][i] = " "
        elif f == "J":
            m = n[0] if n else 0
            rows = range(self.r + 1, self.rows) if m == 0 else range(0, self.r) if m == 1 else range(self.rows)
            for i in rows: self.g[i] = [" "] * self.cols
            if m == 0: self.g[self.r][self.c:] = [" "] * (self.cols - self.c)

    def lines(self):
        return ["".join(r) for r in self.g]


class Pi:
    def __init__(self, cols, rows, agent_dir, session_dir, args):
        self.screen = Screen(cols, rows)
        self.dec = codecs.getincrementaldecoder("utf8")("replace")
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.chdir(agent_dir)
            env = dict(os.environ, PI_CODING_AGENT_DIR=agent_dir, PI_CODING_AGENT_SESSION_DIR=session_dir, TERM="xterm-256color")
            os.execvpe("pi", ["pi", "--offline", "--no-context-files", "--tui-mode", "fullscreen", "-e", REPO, *args], env)
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    def pump(self, secs=0.0, until=None):
        end = time.time() + secs
        while time.time() < end:
            if until and until(self.screen.lines()): return True
            r, _, _ = select.select([self.fd], [], [], 0.1)
            if r:
                try: self.screen.feed(self.dec.decode(os.read(self.fd, 65536)))
                except OSError: break
        return bool(until and until(self.screen.lines()))

    def send(self, s): os.write(self.fd, s.encode())

    def close(self):
        """Ctrl+C twice = clean quit. Returns the exit code, or None if it had to be killed."""
        for _ in range(2):
            try: self.send("\x03")
            except OSError: break
            self.pump(0.15)
        for _ in range(100):
            self.pump(0.1)
            done, st = os.waitpid(self.pid, os.WNOHANG)
            if done: return os.waitstatus_to_exitcode(st)
        os.kill(self.pid, signal.SIGKILL); os.waitpid(self.pid, 0)
        return None


failures = []

def check(ok, msg):
    print(("PASS " if ok else "FAIL ") + msg)
    if not ok: failures.append(msg)

def side(l, where): return l[:32] if where == "left" else l[len(l) - 32:]  # sidebarWidth 32; lines are full width

def sidebar_ok(lines, where="right"):
    return any("New session" in side(l, where) for l in lines) and sum(NEEDLE in side(l, where) for l in lines) == 1

def write_session(sess, cwd):
    """A session file with one user message in the isolated session dir (Pi writes none until a reply)."""
    path = os.path.join(sess, "smoke.jsonl")
    entries = [
        {"type": "session", "version": 3, "id": "smoke-session", "timestamp": "2026-01-01T00:00:00.000Z", "cwd": cwd},
        {"type": "message", "id": "m1", "parentId": None, "timestamp": "2026-01-01T00:00:01.000Z",
         "message": {"role": "user", "content": [{"type": "text", "text": "smoke hello"}], "timestamp": 1767225601000}},
    ]
    with open(path, "w") as f: f.write("".join(json.dumps(e) + "\n" for e in entries))
    return path

def run(cols, rows, body, config=None, session=False):
    with tempfile.TemporaryDirectory() as agent, tempfile.TemporaryDirectory() as sess:
        if config is not None:
            with open(os.path.join(agent, "pi-masterplan.json"), "w") as f: json.dump(config, f)
        args = ["--session", write_session(sess, os.path.realpath(agent))] if session else []
        pi = Pi(cols, rows, agent, sess, args)
        try:
            body(pi)
        finally:
            code = pi.close()
        return code

def dump(pi): print("\n".join(l.rstrip() for l in pi.screen.lines()))  # diagnostics

def wide(pi):
    check(pi.pump(15, sidebar_ok), f"160x45: 'New session' and '{NEEDLE}' in the last 32 cols (default right)")
    pi.send("/reload\r")
    reloaded = pi.pump(30, lambda L: any("Reloaded" in l for l in L))
    check(reloaded, "/reload: 'Reloaded' shown")
    ok = reloaded and pi.pump(15, sidebar_ok)
    if not ok: dump(pi)
    check(ok, "after /reload: sidebar rendered exactly once")
    pi.send("/masterplan-sessions\r")
    current = lambda L: any("● smoke hello · current" in l for l in L)
    ok = pi.pump(15, current)
    if not ok: dump(pi)
    check(ok, "sessions modal lists the current session from the custom session dir")
    pi.send("\x1b")
    check(pi.pump(5, lambda L: not current(L)), "esc closes the sessions modal")

def narrow(pi):
    pi.pump(15, lambda L: any("[Sessions alt+o]" in l for l in L))
    L = pi.screen.lines()
    check(any("[Sessions alt+o]" in l for l in L), "90x40: bar '[Sessions alt+o]' visible")
    check(not any(NEEDLE in l or l.startswith(" New session") for l in L), "90x40: sidebar not shown")

def bar_layout(pi):
    bar = lambda L: any("[Sessions alt+o]" in l for l in L)
    check(pi.pump(15, bar), "bar layout 160x45: bar visible")
    ok = pi.pump(15, lambda L: bar(L) and all(l[120:].strip() == "" for l in L))  # first frames precede the wrap
    if not ok: dump(pi)
    check(ok, "bar layout 160x45: nothing right of col 120 (transcriptMaxWidth)")

def left(pi):
    check(pi.pump(15, lambda L: sidebar_ok(L, "left")), f"sidebarPosition left 160x45: '{NEEDLE}' in the first 32 cols")

for name, cols, rows, body, opts in [("160x45", 160, 45, wide, {"session": True}), ("90x40", 90, 40, narrow, {}),
                                     ("bar layout", 160, 45, bar_layout, {"config": {"layout": "bar"}}),
                                     ("left", 160, 45, left, {"config": {"sidebarPosition": "left"}})]:
    code = run(cols, rows, body, **opts)
    check(code == 0, f"{name}: clean exit after ctrl+c x2 (exit code {code})")
print("SMOKE", "FAIL: " + "; ".join(failures) if failures else "PASS")
sys.exit(1 if failures else 0)
