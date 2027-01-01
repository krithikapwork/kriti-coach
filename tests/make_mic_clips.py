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
    # a real second player is never at exactly the teacher's pitch: 8 cents sharp
    other = np.interp(np.arange(int(len(good) / 1.0046)) * 1.0046, np.arange(len(good)), good).astype(np.float32)
    save("along_late", rest(2.1), other, rest(20))     # starts 0.3 s after the teacher's first note
    # Nobody plays: the microphone only hears the teacher, from a small speaker in a room.
    rng, t = np.random.default_rng(3), np.arange(int(0.4 * SR)) / SR
    room = rng.standard_normal(len(t)) * np.exp(-6.9 * t / 0.35) * 0.035
    room[0] = 1
    heard = np.convolve(np.tanh(2 * render(DHA)), room).astype(np.float32)
    save("speaker", rest(2.1), 0.3 * heard / np.abs(heard).max(), rest(20))
    # A player and the speaker together, the speaker half as loud and just as loud.
    sound = np.concatenate([heard, np.zeros(len(other))])[: len(other)]
    level = lambda x: np.sqrt(np.mean(x**2))
    for name, k in (("both_quiet", 0.5), ("both_loud", 1.0)):
        early = np.concatenate([sound[int(0.1 * SR):], np.zeros(int(0.1 * SR))])      # the player comes in 0.1 s after the teacher
        save(name, rest(1.9), (sound * k * level(other) / level(sound))[: int(0.1 * SR)].astype(np.float32), (other + early * k * level(other) / level(sound)).astype(np.float32), rest(20))
    # A longer song for hands-free turns.
    save("song", *[x for _ in range(5) for x in (render(DHA)[: int(3.55 * SR)],)])
    save("nobody", rest(40))
    # The Record screen: one count-in, then the student alone.
    save("record_good", rest(3.2), good, rest(20))
    save("record_bad", rest(3.2), bad, rest(20))
    save("loop", rest(length + 1.5), bad, rest(1 + 2.2 + length + 1.5), good, rest(20))


if __name__ == "__main__":
    main(sys.argv[1])
