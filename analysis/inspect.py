"""Draw the detected pitch over a clip's spectrogram, to judge tracking by eye.

python -m analysis.inspect clip.m4a out.png [--start 0] [--seconds 20] [--sa 146.8]
"""
import argparse

import librosa
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from .config import DEFAULT as cfg
from .pitch import load_audio, track
from .segment import segment
from .tonic import suggest_tonic


def main():
    p = argparse.ArgumentParser()
    p.add_argument("clip"), p.add_argument("out")
    p.add_argument("--start", type=float, default=0), p.add_argument("--seconds", type=float, default=20)
    p.add_argument("--sa", type=float)
    a = p.parse_args()
    y = load_audio(a.clip, cfg.sr)
    total = len(y) / cfg.sr
    y = y[int(a.start * cfg.sr):int((a.start + a.seconds) * cfg.sr)]
    tr = track(y)
    sa = a.sa or suggest_tonic(tr)
    segs = segment(tr, sa)
    voiced = ~np.isnan(tr.f0)
    jumps = np.abs(np.diff(1200 * np.log2(tr.f0))) > 400
    print(f"{a.clip}: {total:.0f}s long, showing {a.start:g}-{a.start + a.seconds:g}s | Sa {sa:.1f} Hz | "
          f"pitched {voiced.mean():.0%} | big jumps {np.nansum(jumps)} | plucks {len(tr.plucks)} | swaras {len(segs)}")
    print("  " + " ".join(s.name + {"pulled": "~", "slide": "/", "steady": ""}[s.movement.kind] for s in segs))
    s = librosa.amplitude_to_db(np.abs(librosa.stft(y, n_fft=2048, hop_length=cfg.hop)), ref=np.max)
    fig, ax = plt.subplots(figsize=(18, 7))
    ax.imshow(s, origin="lower", aspect="auto", cmap="gray_r", vmin=-70, vmax=0,
              extent=[0, len(y) / cfg.sr, 0, cfg.sr / 2])
    ax.plot(tr.times, tr.f0, color="red", lw=1.3)
    for x in tr.plucks:
        ax.axvline(tr.times[x], color="tab:blue", lw=0.5, alpha=0.6)
    ax.set(ylim=(60, 1000), yscale="log", xlabel="seconds", ylabel="Hz")
    ax.set_yticks([sa * r for r in (.5, .75, 1, 1.5, 2, 3) if 60 < sa * r < 1000],
                  [n for r, n in ((.5, ".S"), (.75, ".P"), (1, "S"), (1.5, "P"), (2, "S'"), (3, "P'")) if 60 < sa * r < 1000])
    fig.tight_layout()
    fig.savefig(a.out, dpi=75)


if __name__ == "__main__":
    main()
