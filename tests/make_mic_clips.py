"""Clips for tests/live_page.js: a teacher phrase and simulated microphone recordings."""
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

from .synth import SR, edit, render
from .test_compare import DHA


def main(folder):
    out = Path(folder)
    good, bad = render(DHA, seed=1), render(edit(DHA, 1, osc=(100, 100, 500)), seed=2)
    rest = lambda s: 0.001 * np.random.default_rng(0).standard_normal(int(s * SR)).astype(np.float32)
    length = len(render(DHA)) / SR
    save = lambda name, *parts: sf.write(out / f"{name}.wav", np.concatenate(parts), SR)
    save("teacher", render(DHA))
    save("repeat_good", rest(length + 1.5), good, rest(20))
    save("repeat_bad", rest(length + 1.5), bad, rest(20))
    save("along_late", rest(2.1), good, rest(20))     # starts 0.3 s after the teacher's first note
    save("loop", rest(length + 1.5), bad, rest(1 + 2.2 + length + 1.5), good, rest(20))


if __name__ == "__main__":
    main(sys.argv[1])
