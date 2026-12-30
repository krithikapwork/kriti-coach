"""Suggest Sa. This is only a suggestion: Sa and Pa are easily confused, so people confirm it."""
import numpy as np

from .pitch import Track


def _histogram(tr: Track) -> np.ndarray:
    """Time spent at each pitch class, in 10-cent bins, counting held notes only."""
    c = 1200 * np.log2(tr.f0)
    steady = np.abs(np.gradient(c)) < 8
    h, _ = np.histogram(c[steady] % 1200, bins=120, range=(0, 1200))
    kernel = np.exp(-0.5 * (np.arange(-6, 7) / 2.0) ** 2)
    return np.convolve(np.tile(h, 3), kernel, "same")[120:240].astype(float)


def suggest_tonic(tr: Track, low: float = 110.0) -> float:
    """Best guess for Sa in Hz, between `low` and one octave above it."""
    h = _histogram(tr)
    if h.sum() == 0:
        raise ValueError("No held notes were found to suggest Sa from.")
    score = h + 0.6 * np.roll(h, -70)          # Pa is 700 cents above Sa
    last = tr.f0[~np.isnan(tr.f0)][-20:]       # phrases often rest on Sa or Pa
    score[int(1200 * np.log2(np.median(last)) % 1200 // 10) % 120] += 0.3 * h.max()
    pc = np.argmax(score) * 10 + 5
    return float(low * 2 ** (((pc - 1200 * np.log2(low)) % 1200) / 1200))


def suggest_student_tonic(teacher: Track, teacher_tonic: float, student: Track) -> float:
    """The student's Sa that makes their phrase line up best with the teacher's, in any octave."""
    def hist(c):
        c = c[~np.isnan(c)]
        h, _ = np.histogram(c, bins=720, range=(-3600, 3600))
        return np.convolve(h, np.hanning(9), "same")

    a = hist(teacher.cents(teacher_tonic))
    b = hist(student.cents(teacher_tonic))
    shift = (np.argmax(np.correlate(b, a, "full")) - (len(a) - 1)) * 10
    return float(teacher_tonic * 2 ** (shift / 1200))
