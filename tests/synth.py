"""Synthesized plucked phrases. Useful for known mistakes; no substitute for a real veena."""
from dataclasses import dataclass, replace

import numpy as np

SR = 16000


@dataclass(frozen=True)
class Note:
    cents: float
    dur: float = 0.5
    osc: float | tuple = 0.0  # pull height in cents above the swara; a tuple gives one height per pull
    cycles: float = 0.0
    slide_from: float = 0.0  # start this many cents away and glide in
    pluck: bool = True


def render(notes, tonic=146.8, tempo=1.0, drone=0.0, noise=0.002, seed=0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    cents, amp, burst = [], [], []
    level_t = 0.0
    prev = notes[0].cents
    for n in notes:
        m = int(n.dur * tempo * SR)
        t = np.arange(m) / SR
        c = np.full(m, float(n.cents))
        if n.cycles:
            osc = n.osc
            if isinstance(osc, tuple):
                osc = np.array(osc)[np.minimum(np.arange(m) * len(osc) // m, len(osc) - 1)]
            c += osc * 0.5 * (1 - np.cos(2 * np.pi * n.cycles * np.arange(m) / m))
        if n.slide_from:
            k = m // 2
            c[:k] += n.slide_from * 0.5 * (1 + np.cos(np.pi * np.arange(k) / k))
        if not n.pluck:                       # slide along the fret from the previous swara
            k = int(0.06 * SR)
            c[:k] = prev + (c[:k] - prev) * 0.5 * (1 - np.cos(np.pi * np.arange(k) / k))
        else:
            level_t = 0.0
        prev = c[-1]
        cents.append(c)
        amp.append(np.exp(-(level_t + t) / 0.9) * (np.minimum(1, t / 0.004) if n.pluck else 1))
        burst.append(np.exp(-t / 0.006) * (0.25 if n.pluck else 0))
        level_t += m / SR
    c, amp, burst = map(np.concatenate, (cents, amp, burst))
    phase = 2 * np.pi * np.cumsum(tonic * 2 ** (c / 1200)) / SR
    y = sum(np.sin(h * phase) * amp ** (1 + 0.25 * h) / h ** 1.1 for h in range(1, 9))
    y = 0.3 * y + burst * rng.standard_normal(len(y))
    if drone:                                 # open side strings ringing on
        t = np.arange(len(y)) / SR
        y += drone * sum(np.sin(2 * np.pi * tonic * r * t) for r in (1, 1.5, 2))
    pad = np.zeros(int(0.3 * SR))
    y = np.concatenate([pad, y, pad])
    return (y + noise * rng.standard_normal(len(y))).astype(np.float32)


def edit(notes, i, **changes):
    return [replace(n, **changes) if k == i else n for k, n in enumerate(notes)]
