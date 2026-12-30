"""Split a phrase into swaras, keeping each gamaka attached to its swara."""
from dataclasses import dataclass

import numpy as np
from scipy.signal import find_peaks

from .config import DEFAULT, Config
from .pitch import Track, filled, local_range

SWARAS = ["S", "R1", "R2", "G2", "G3", "M1", "M2", "P", "D1", "D2", "N2", "N3"]


def swara_name(cents: float) -> str:
    """Nearest swara. R2/G1, G2/R3, D2/N1 and N2/D3 share pitches, so the teacher may rename them."""
    n = int(round(cents / 100))
    octave, pc = divmod(n, 12)
    return "." * max(0, -octave) + SWARAS[pc] + "'" * max(0, octave)


@dataclass
class Movement:
    kind: str                       # steady | pulled | slide
    extent: float                   # cents
    centre: float                   # cents: the swara being held, not the middle of the movement
    pulls: tuple[float, ...] = ()   # the pitch each pull reaches, in cents


@dataclass
class Segment:
    start: int      # frames
    end: int
    name: str
    movement: Movement


def describe(c: np.ndarray, cfg: Config = DEFAULT) -> Movement:
    """How the pitch moves within one swara.

    A pull rises and comes back. Dha pulled up to high Sa is still Dha, so the held swara is taken
    from the low points around the pulls.
    """
    trim = min(4, len(c) // 6)
    c = c[trim:len(c) - trim] if trim else c
    lo, hi = np.percentile(c, [4, 96])
    extent = float(hi - lo)
    if extent < cfg.gamaka_min_cents:
        return Movement("steady", extent, float(np.median(c)))
    tops, _ = find_peaks(c, prominence=cfg.turn_cents)
    if not len(tops):
        return Movement("slide", extent, float(np.median(c)))
    if c[-1] - c[tops[-1]:].min() >= cfg.turn_cents:      # a last pull that is not released
        tops = np.append(tops, len(c) - 1)
    edges = np.r_[0, tops, len(c)]
    lows = [c[a:b].min() for a, b in zip(edges, edges[1:]) if b > a]
    return Movement("pulled", extent, float(np.median(lows)), tuple(float(c[t]) for t in tops))


def active_range(tr: Track) -> tuple[int, int]:
    """Frames from the first to the last clearly pitched sound."""
    ok = np.flatnonzero(~np.isnan(tr.f0))
    if len(ok) < 10:
        raise ValueError("No clear pitch was found in the recording.")
    start = ok[0]
    near = tr.plucks[np.abs(tr.plucks - start) <= 8]
    return int(min(start, near[0]) if len(near) else start), int(ok[-1]) + 1


def _split_glides(c: np.ndarray, a: int, b: int, cfg: Config, fps: float) -> list[int]:
    """Extra cut points where one pluck slides between two held swaras."""
    if describe(c[a:b], cfg).kind != "slide":
        return []
    min_len = int(cfg.plateau_min_s * fps)
    flat = local_range(c[a:b], 7) < cfg.plateau_cents
    edges = np.flatnonzero(np.diff(np.r_[0, flat.astype(int), 0]))
    plateaus = [(s, e, np.median(c[a + s:a + e])) for s, e in edges.reshape(-1, 2) if e - s >= min_len]
    cuts = []
    for (_, e0, p0), (s1, _, p1) in zip(plateaus, plateaus[1:]):
        if abs(p1 - p0) >= cfg.new_swara_cents:
            cuts.append(a + (e0 + s1) // 2)
    return cuts


def segment(tr: Track, tonic_hz: float, cfg: Config = DEFAULT) -> list[Segment]:
    fps = cfg.sr / cfg.hop
    c = filled(tr.cents(tonic_hz))
    start, end = active_range(tr)
    min_len = int(cfg.min_segment_s * fps)
    bounds = [start]
    for p in tr.plucks:
        if p - bounds[-1] >= min_len and end - p >= min_len:
            bounds.append(int(p))
    bounds.append(end)
    cuts = [x for a, b in zip(bounds, bounds[1:]) for x in _split_glides(c, a, b, cfg, fps)]
    bounds = sorted(set(bounds + cuts))
    out = []
    for a, b in zip(bounds, bounds[1:]):
        m = describe(c[a:b], cfg)
        out.append(Segment(a, b, swara_name(m.centre), m))
    return out
