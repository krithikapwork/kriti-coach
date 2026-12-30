"""Compare a student's phrase with the teacher's, swara by swara."""
from dataclasses import asdict, dataclass, field

import librosa
import numpy as np

from .config import DEFAULT, Config
from .pitch import Track, filled
from .segment import Segment, active_range, describe, segment, swara_name


@dataclass
class Issue:
    kind: str
    message: str


@dataclass
class Result:
    swara: str
    teacher_span: tuple[float, float]           # seconds
    student_span: tuple[float, float] | None
    issues: list[Issue] = field(default_factory=list)


@dataclass
class Report:
    results: list[Result]
    tempo_ratio: float          # above 1: the student is slower
    same_phrase: bool

    @property
    def issues(self) -> list[tuple[int, str]]:
        return [(i, x.kind) for i, r in enumerate(self.results) for x in r.issues]

    def to_dict(self) -> dict:
        return asdict(self)


def _pluck_feature(tr: Track, a: int, b: int) -> np.ndarray:
    f = np.zeros(b - a)
    for p in tr.plucks:
        if a <= p < b:
            i = np.arange(max(a, p - 3), min(b, p + 4))
            f[i - a] = np.maximum(f[i - a], 1 - np.abs(i - p) / 4)
    return f


def _align(tc, sc, tp, sp, cfg: Config) -> tuple[np.ndarray, np.ndarray]:
    """Dynamic time warping: for each teacher frame, the first and last matching student frame."""
    cost = np.minimum(np.abs(tc[:, None] - sc[None, :]) / 100, cfg.max_pitch_cost)
    cost += 0.8 * np.abs(tp[:, None] - sp[None, :])
    _, path = librosa.sequence.dtw(C=cost, step_sizes_sigma=np.array([[1, 1], [0, 1], [1, 0]]),
                                   weights_add=np.array([0.0, cfg.stretch_cost, cfg.stretch_cost]))
    first = np.full(len(tc), len(sc))
    last = np.zeros(len(tc), dtype=int)
    np.minimum.at(first, path[:, 0], path[:, 1])
    np.maximum.at(last, path[:, 0], path[:, 1])
    return first, last


def _snap(frame: int, plucks: np.ndarray, reach: int = 8) -> int:
    if len(plucks):
        p = plucks[np.argmin(np.abs(plucks - frame))]
        if abs(p - frame) <= reach:
            return int(p)
    return frame


def _times(n: int) -> str:
    return f"{n} time" if n == 1 else f"{n} times"


def _pulls(name: str, t, s, cfg: Config) -> list[Issue]:
    """Compare how many times the string is pulled, then which swara each pull reaches."""
    n, m = len(t.pulls), len(s.pulls)
    if not m:
        return [Issue("gamaka_missing", f"{name}: the teacher pulls {_times(n)} here and you did not.")]
    # Every pull counts in a short gamaka; a long, fast one gets some leeway.
    if abs(m - n) >= max(1, cfg.pull_tolerance * n):
        return [Issue("gamaka_count", f"{name}: the teacher pulls {_times(n)} and you pulled {_times(m)}.")]
    want = np.array(t.pulls) - t.centre
    got = np.array(s.pulls) - s.centre
    if m != n:
        want, got = np.array([np.median(want)]), np.array([np.median(got)])
    off = (np.abs(got - want) >= cfg.reach_cents) | (got < cfg.shallow_ratio * want) | (got > cfg.wide_ratio * want)
    if not off.any():
        return []
    parts = []
    for k in np.flatnonzero(off):
        which = "the pull" if len(want) == 1 else f"pull {k + 1}"
        a, b = swara_name(t.centre + want[k]), swara_name(t.centre + got[k])
        if a != b:
            parts.append(f"{which} should reach {a}, yours reached {b}")
        else:
            parts.append(f"{which} should go {'higher' if got[k] < want[k] else 'less high'}")
    kind = "gamaka_shallow" if np.sum((got - want)[off]) < 0 else "gamaka_wide"
    return [Issue(kind, f"{name}: " + "; ".join(parts) + ".")]


def _pitch_and_gamaka(name: str, t, s, cfg: Config) -> list[Issue]:
    out = []
    diff = s.centre - t.centre
    if t.pulls:
        out = _pulls(name, t, s, cfg)
    elif s.pulls:
        out.append(Issue("gamaka_added", f"{name}: the teacher does not pull here and you did."))
    elif t.kind == "slide" and s.extent < 0.5 * t.extent:
        out.append(Issue("gamaka_missing", f"{name}: the teacher slides here and you did not."))

    if abs(diff) >= cfg.wrong_swara_cents and (not out or abs(diff) >= 150):
        out.insert(0, Issue("wrong_swara", f"{name}: you played {swara_name(s.centre)} instead."))
    elif not out and abs(diff) >= cfg.off_pitch_cents:
        word = "sharp" if diff > 0 else "flat"
        out.append(Issue("off_pitch", f"{name}: you are {word} by about {abs(diff):.0f} cents."))
    return out


def compare(teacher: Track, teacher_tonic: float, student: Track, student_tonic: float,
            cfg: Config = DEFAULT, segments: list[Segment] | None = None) -> Report:
    """`segments` are the teacher's swaras; pass the corrected ones once a teacher has edited them."""
    dt = cfg.hop / cfg.sr
    segments = segments or segment(teacher, teacher_tonic, cfg)
    tc, sc = filled(teacher.cents(teacher_tonic)), filled(student.cents(student_tonic))
    ta, tb = active_range(teacher)
    sa, sb = active_range(student)
    first, last = _align(tc[ta:tb], sc[sa:sb], _pluck_feature(teacher, ta, tb), _pluck_feature(student, sa, sb), cfg)

    spans = []
    for g in segments:
        a = _snap(sa + int(first[g.start - ta]), student.plucks)
        b = sa + int(last[g.end - 1 - ta]) + 1
        spans.append((a, b if b >= sb - 1 else _snap(b, student.plucks)))
    ratios = np.array([max(0, b - a) / (g.end - g.start) for g, (a, b) in zip(segments, spans)])
    played = ratios[ratios > 0.2]
    tempo = float(np.median(played)) if len(played) else 1.0

    results = []
    for i, (g, (a, b)) in enumerate(zip(segments, spans)):
        r = Result(g.name, (g.start * dt, g.end * dt), None)
        results.append(r)
        relative = ratios[i] / tempo
        if relative < cfg.missed_ratio or b - a < 4:
            r.issues.append(Issue("missed", f"{g.name}: this swara was missed."))
            continue
        r.student_span = (a * dt, b * dt)
        if np.mean(~np.isnan(student.f0[a:b])) < cfg.min_voiced:
            r.issues.append(Issue("unclear", f"{g.name}: the recording is not clear enough to judge here."))
            continue
        r.issues += _pitch_and_gamaka(g.name, g.movement, describe(sc[a:b], cfg), cfg)
        off = abs((b - a) - (g.end - g.start) * tempo) * dt
        # The last swara fades out, so its length says little.
        if i < len(segments) - 1 and off >= cfg.min_timing_diff_s:
            if relative < cfg.short_ratio:
                r.issues.append(Issue("too_short", f"{g.name}: held shorter than the teacher's."))
            elif relative > cfg.long_ratio:
                r.issues.append(Issue("too_long", f"{g.name}: held longer than the teacher's."))

    _mark_extras(results, segments, student, student_tonic, first, last, ta, sa, tc, sc, cfg)
    bad = sum(any(x.kind in ("missed", "wrong_swara", "extra") for x in r.issues) for r in results)
    return Report(results, tempo, bad < cfg.different_phrase_ratio * len(results))


def _mark_extras(results, segments, student, tonic, first, last, ta, sa, tc, sc, cfg) -> None:
    """A student swara squeezed onto a sliver of the teacher's phrase, at another pitch, is an extra."""
    for g in segment(student, tonic, cfg):
        a, b = g.start - sa, g.end - sa
        hit = np.flatnonzero((first < b) & (last >= a))
        if not len(hit) or len(hit) >= cfg.missed_ratio * (b - a):
            continue
        near = tc[ta + hit[0]:ta + hit[-1] + 1]
        if np.min(np.abs(near - np.median(sc[g.start:g.end]))) < cfg.wrong_swara_cents:
            continue
        i = next((k for k, s in enumerate(segments) if s.end > ta + hit[len(hit) // 2]), len(segments) - 1)
        r = results[i]
        # The extra note was counted as part of this swara, so its other findings are not reliable.
        r.issues = [x for x in r.issues if x.kind not in ("too_long", "gamaka_added")]
        r.issues.append(Issue("extra", f"Near {r.swara}: you played an extra {g.name}."))
