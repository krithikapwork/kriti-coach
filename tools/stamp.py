"""Stamp live/index.html with the version of its scripts. Run before each push: python tools/stamp.py"""
import hashlib
import re
from pathlib import Path

LIVE = Path(__file__).resolve().parent.parent / "live"


def stamped(html):
    # beat.js is stamped inside the page, so that versions from before it can still check and load this one.
    beat = hashlib.sha256((LIVE / "beat.js").read_bytes()).hexdigest()[:10]
    page = re.sub(r'data-beat="\w+"', f'data-beat="{beat}"', re.sub(r"\.js\?v=\w+", ".js", html))
    v = hashlib.sha256(b"".join([page.encode(), (LIVE / "app.js").read_bytes(), (LIVE / "engine.js").read_bytes()])).hexdigest()[:10]
    return re.sub(r'src="(engine|app|beat)\.js"', rf'src="\1.js?v={v}"', page)


if __name__ == "__main__":
    page = LIVE / "index.html"
    page.write_text(stamped(page.read_text()))
