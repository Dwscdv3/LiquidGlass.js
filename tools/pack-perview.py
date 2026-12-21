"""Export the optional 色廊 branch from its schema-19 base, without changing either index."""
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent.parent
TREE = ROOT / ".worktrees/PERView"
OUT = ROOT / "dist/ColorGallery-liquid-glass.patch"
BASE = "b4419712dc049cfefa67210e75f748ef6fc8f402"
FILES = (
    "web/app.js", "web/index.html", "web/edge-scroll.js",
    "web/glass-ui.css", "web/glass-ui.js", "web/liquid-glass.css",
    "web/liquid-glass.js", "test/glass-ui.test.mjs", "docs/LIQUID-GLASS.md",
)


def git(*args, env=None):
    cmd = ["git", "-c", "core.quotepath=false", *args]
    return subprocess.check_output(cmd, cwd=TREE, env=env)


def export():
    top = Path(git("rev-parse", "--show-toplevel").decode().strip())
    if (top.resolve() != TREE.resolve()
            or git("branch", "--show-current").strip() != b"experiment/liquid-glass-ui"):
        raise SystemExit("Use the experimental UI worktree")
    git("merge-base", "--is-ancestor", BASE, "HEAD")
    for name in FILES:
        p = TREE / name
        if not p.is_file() or p.is_symlink() or not p.resolve().is_relative_to(top.resolve()):
            raise SystemExit(f"Unexpected patch input: {name}")
    flags = ["--binary", "--no-color", "--no-ext-diff", "--no-textconv"]
    data = git("diff", *flags, BASE, "--", *FILES)
    if data.count(b"diff --git ") != len(FILES):
        raise SystemExit("Check base and patch manifest before exporting again")
    OUT.parent.mkdir(exist_ok=True)
    # A fresh clone may only have the experiment checked out. Test forward
    # application against an isolated index populated with its exact base.
    with TemporaryDirectory(dir=OUT.parent) as folder:
        patch = Path(folder) / OUT.name
        patch.write_bytes(data)
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(folder) / "index"))
        git("read-tree", BASE, env=env)
        git("apply", "--check", "--cached", "--whitespace=error", str(patch), env=env)
        git("apply", "--check", "--reverse", str(patch))
        patch.replace(OUT)
    print(OUT.name, len(data), "bytes, forward and reverse validation passed")


if __name__ == "__main__":
    export()
