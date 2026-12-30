"""Audio -> pitch curve, loudness curve and pluck times."""
import subprocess
from dataclasses import dataclass

import librosa
import numpy as np
import soundfile as sf
from scipy.ndimage import maximum_filter1d, median_filter, minimum_filter1d
from scipy.signal import find_peaks

from .config import DEFAULT, Config


@dataclass
class Track:
    times: np.ndarray    # seconds
    f0: np.ndarray       # Hz, NaN where there is no clear pitch
    db: np.ndarray       # loudness relative to the loudest frame
    plucks: np.ndarray   # frame indices

    def cents(self, tonic_hz: float) -> np.ndarray:
        return 1200 * np.log2(self.f0 / tonic_hz)


def load_audio(path, sr: int) -> np.ndarray:
    try:
        y, file_sr = sf.read(str(path), dtype="float32", always_2d=True)
        y = y.mean(axis=1)
        return y if file_sr == sr else librosa.resample(y, orig_sr=file_sr, target_sr=sr)
    except sf.LibsndfileError:
        # Phone and browser formats (m4a, webm) need ffmpeg.
        import imageio_ffmpeg
        cmd = [imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-i", str(path),
               "-f", "f32le", "-ac", "1", "-ar", str(sr), "-"]
        run = subprocess.run(cmd, capture_output=True)
        if run.returncode or not run.stdout:
            raise ValueError(f"Could not read audio: {run.stderr.decode(errors='replace')[:300]}")
        return np.frombuffer(run.stdout, dtype=np.float32)


def fix_octave_jumps(f0: np.ndarray, plucks: np.ndarray, max_frames: int = 20) -> np.ndarray:
    """Undo short runs that sit an octave away from the pitch on both sides.

    A run that starts with a pluck is kept: the player really went from G to high G and back.
    """
    f0 = f0.copy()
    idx = np.flatnonzero(~np.isnan(f0))
    if len(idx) < 3:
        return f0
    c = 1200 * np.log2(f0[idx])
    jumps = np.flatnonzero(np.abs(np.abs(np.diff(c)) - 1200) < 150) + 1
    i = 0
    while i < len(jumps) - 1:
        a, b = jumps[i], jumps[i + 1]
        up, back = c[a] - c[a - 1], c[b] - c[b - 1]
        plucked = np.any(np.abs(plucks - idx[a]) <= 5)
        if b - a <= max_frames and up * back < 0 and not plucked:
            c[a:b] -= np.sign(up) * 1200
            i += 2
        else:
            i += 1
    f0[idx] = 2 ** (c / 1200)
    return f0


def raise_missed_octaves(y: np.ndarray, f0: np.ndarray, plucks: np.ndarray, cfg: Config) -> np.ndarray:
    """After a pluck, correct notes that were tracked an octave too low.

    The tracker avoids large jumps, so on G to high G it can stay on the low G. A string really
    sounding low G has odd harmonics (1, 3, 5 times the pitch). If those are absent, it is high G.
    """
    f0 = f0.copy()
    spec = np.abs(librosa.stft(y, n_fft=cfg.frame, hop_length=cfg.hop)) ** 2
    bin_hz = cfg.sr / cfg.frame
    for a, b in zip(plucks, np.r_[plucks[1:], len(f0)]):
        edge = min(4, (b - a) // 4)              # neighbouring notes leak into the edges
        frames = np.arange(a + edge, b - edge)
        frames = frames[~np.isnan(f0[frames])]
        if len(frames) < 4 or np.median(f0[frames]) < 90:
            continue

        def power(h):
            centre = np.round(h * f0[frames] / bin_hz).astype(int)
            return np.max([spec[np.minimum(centre + k, len(spec) - 1), frames] for k in (-1, 0, 1)], axis=0)

        odd, even = power(1) + power(3) + power(5), power(2) + power(4) + power(6)
        if np.median(10 * np.log10((odd + 1e-12) / (even + 1e-12))) < cfg.octave_odd_db:
            f0[a:b] *= 2
    return f0


def sound_floor(db: np.ndarray, cfg: Config) -> float:
    """Loudness below which we hear the room, not the veena."""
    room = np.percentile(db, 5) + cfg.noise_margin_db
    return max(cfg.silence_db, min(room, -30.0))   # capped: a clip may have no quiet part


def find_plucks(y: np.ndarray, db: np.ndarray, floor: float, cfg: Config) -> np.ndarray:
    """A pluck is a sudden burst of high-frequency sound. Bending the string or sliding does not make one."""
    spec = np.abs(librosa.stft(y, n_fft=512, hop_length=cfg.hop))[:, :len(db)]
    freqs = librosa.fft_frequencies(sr=cfg.sr, n_fft=512)
    band = (freqs > 1500) & (freqs < 6000)
    high = 20 * np.log10(np.sqrt((spec[band] ** 2).mean(axis=0)) + 1e-6)
    padded = np.pad(high, (4, 1), mode="edge")
    n = len(high)
    before = np.mean([padded[k:k + n] for k in range(3)], axis=0)       # 40 to 20 ms earlier
    rise = np.maximum(high, padded[5:5 + n]) - before
    peaks, _ = find_peaks(np.pad(rise, 1, constant_values=-1e9), height=cfg.pluck_rise_db, distance=8)
    peaks = peaks - 1
    def louder(p):     # the whole sound must also get louder, or a wide gamaka could pass
        after = db[p:p + 7].max()
        return after > floor and after - db[max(0, p - 6):max(1, p - 1)].min() >= cfg.pluck_loudness_db

    return np.array([p for p in peaks if louder(p)], dtype=int)


def track(audio, cfg: Config = DEFAULT) -> Track:
    """`audio` is a path, or samples already at cfg.sr."""
    y = audio if isinstance(audio, np.ndarray) else load_audio(audio, cfg.sr)
    y = y.astype(np.float32)
    if len(y) < cfg.sr // 4 or np.max(np.abs(y)) < 1e-4:
        raise ValueError("The recording is too short or silent.")
    f0, voiced, _ = librosa.pyin(y, fmin=cfg.fmin, fmax=cfg.fmax, sr=cfg.sr,
                                 frame_length=cfg.frame, hop_length=cfg.hop,
                                 max_transition_rate=60)
    rms = librosa.feature.rms(y=y, frame_length=256, hop_length=cfg.hop)[0][:len(f0)]
    db = 20 * np.log10(np.maximum(rms, 1e-6) / rms.max())
    floor = sound_floor(db, cfg)
    f0 = np.where(voiced & (db > floor), f0, np.nan)
    plucks = find_plucks(y, db, floor, cfg)
    f0 = raise_missed_octaves(y, fix_octave_jumps(f0, plucks), plucks, cfg)
    times = np.arange(len(f0)) * cfg.hop / cfg.sr
    return Track(times, f0, db, plucks)


def filled(cents: np.ndarray, smooth: int = 5) -> np.ndarray:
    """Fill gaps with the neighbouring pitch and remove single-frame spikes."""
    ok = np.flatnonzero(~np.isnan(cents))
    if len(ok) == 0:
        raise ValueError("No clear pitch was found in the recording.")
    prev = np.maximum.accumulate(np.where(np.isnan(cents), ok[0], np.arange(len(cents))))
    return median_filter(cents[prev], size=smooth, mode="nearest")


def local_range(c: np.ndarray, width: int) -> np.ndarray:
    return maximum_filter1d(c, width) - minimum_filter1d(c, width)
