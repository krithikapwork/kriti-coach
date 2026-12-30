"""The page's JavaScript engine must agree with the Python one."""
import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from .synth import Note, edit, render
from .test_compare import DHA, JUMP, PHRASE, SA

ENGINE = Path(__file__).parent.parent / "live" / "engine.js"
RUN = """
require(process.argv[1]);
const fs = require('fs'), V = globalThis.Veena, jobs = JSON.parse(fs.readFileSync(0));
const load = (p) => { const b = fs.readFileSync(p); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const seen = {}, get = (p) => seen[p] = seen[p] || V.track(load(p));
console.log(JSON.stringify(jobs.map(([t, s, sa]) => {
  const r = V.compare(get(t), 146.8, get(s), sa);
  return { names: r.results.map((x) => x.name), issues: r.results.flatMap((x, i) => x.issues.map((y) => [i, y[0]])),
           text: r.results.flatMap((x) => x.issues.map((y) => y[1])), sa: V.suggestSa(get(t)) };
})));
"""
CASES = {
    "same": (PHRASE, PHRASE, {}, []),
    "slower": (PHRASE, PHRASE, {"tempo": 1.4}, []),
    "faster": (PHRASE, PHRASE, {"tempo": 0.75}, []),
    "other shruti": (PHRASE, PHRASE, {"tonic": 164.8}, []),
    "noisy": (PHRASE, PHRASE, {"noise": 0.01}, []),
    "drone": (PHRASE, PHRASE, {"drone": 0.01}, []),
    "wrong swara": (PHRASE, edit(PHRASE, 1, cents=300), {}, [[1, "wrong_swara"]]),
    "flat": (PHRASE, edit(PHRASE, 5, cents=850), {}, [[5, "off_pitch"]]),
    "no gamaka": (PHRASE, edit(PHRASE, 2, osc=0, cycles=0), {}, [[2, "gamaka_missing"]]),
    "shallow": (PHRASE, edit(PHRASE, 2, osc=75), {}, [[2, "gamaka_shallow"]]),
    "wide": (PHRASE, edit(PHRASE, 2, osc=260), {}, [[2, "gamaka_wide"]]),
    "fewer pulls": (PHRASE, edit(PHRASE, 2, cycles=3), {}, [[2, "gamaka_count"]]),
    "no slide": (PHRASE, edit(PHRASE, 4, slide_from=0), {}, [[4, "gamaka_missing"]]),
    "added pull": (PHRASE, edit(PHRASE, 5, osc=120, cycles=3), {}, [[5, "gamaka_added"]]),
    "too long": (PHRASE, edit(PHRASE, 1, dur=1.0), {}, [[1, "too_long"]]),
    "too short": (PHRASE, edit(PHRASE, 3, dur=0.25), {}, [[3, "too_short"]]),
    "missed": (PHRASE, PHRASE[:3] + PHRASE[4:], {}, [[3, "missed"]]),
    "dha": (DHA, DHA, {}, []),
    "dha short pull": (DHA, edit(DHA, 1, osc=(100, 100, 500)), {}, [[1, "gamaka_shallow"]]),
    "octave jump": (JUMP, JUMP, {}, []),
    "missed octave jump": (JUMP, edit(JUMP, 1, cents=300), {}, [[1, "wrong_swara"]]),
}


@pytest.fixture(scope="module")
def results(tmp_path_factory):
    if not shutil.which("node"):
        pytest.skip("node is not installed")
    folder = tmp_path_factory.mktemp("audio")
    jobs = []
    for i, (teacher, student, kw, _) in enumerate(CASES.values()):
        kw = {"tonic": SA, **kw}
        render(teacher, SA).tofile(folder / f"t{i}")
        render(student, seed=1, **kw).tofile(folder / f"s{i}")
        jobs.append([str(folder / f"t{i}"), str(folder / f"s{i}"), kw["tonic"]])
    run = subprocess.run(["node", "-e", RUN, str(ENGINE)], input=json.dumps(jobs), capture_output=True, text=True)
    assert run.returncode == 0, run.stderr
    return dict(zip(CASES, json.loads(run.stdout)))


@pytest.mark.parametrize("case", CASES)
def test_page_engine(results, case):
    assert results[case]["issues"] == CASES[case][3], results[case]


def test_page_engine_names(results):
    assert results["same"]["names"] == ["S", "R2", "G3", "M1", "P", "D2", "S'"]
    assert results["dha"]["names"] == ["P", "D2", "P", "M1"]
    assert results["octave jump"]["names"] == ["G2", "G2'", "G2", "R2", ".N2", "S"]
    assert results["dha short pull"]["text"] == ["pull 2 reached N2, not S'"]
    assert abs(1200 * np.log2(results["same"]["sa"] / SA)) < 25


def test_page_is_stamped_with_its_version():
    """Installed copies only update when the stamp changes. Fix with: python tools/stamp.py"""
    from tools.stamp import LIVE, stamped
    html = (LIVE / "index.html").read_text()
    assert html == stamped(html)
