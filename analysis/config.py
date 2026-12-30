"""Every tolerance in one place. These are starting guesses, to be tuned with a teacher (phase 3)."""
from dataclasses import dataclass


@dataclass(frozen=True)
class Config:
    # Pitch tracking
    sr: int = 16000
    hop: int = 160              # 10 ms
    frame: int = 1024           # 64 ms: short enough to follow a fast kampita
    fmin: float = 60.0
    fmax: float = 1100.0
    silence_db: float = -45.0   # relative to the loudest frame
    noise_margin_db: float = 10.0  # a note must be this much louder than the room
    pluck_rise_db: float = 6.0  # high-frequency jump that marks a pluck
    pluck_loudness_db: float = 1.5
    octave_odd_db: float = -18.0  # odd harmonics weaker than this mean the note is an octave higher

    # Segmentation
    plateau_cents: float = 45.0
    plateau_min_s: float = 0.12
    new_swara_cents: float = 80.0
    min_segment_s: float = 0.08

    # Alignment. Costs are per frame, in semitones.
    max_pitch_cost: float = 1.5
    stretch_cost: float = 0.8   # high enough that a wrong swara is not read as one missed plus one extra

    # Feedback
    off_pitch_cents: float = 35.0
    wrong_swara_cents: float = 75.0
    gamaka_min_cents: float = 50.0    # movement smaller than this counts as steady
    turn_cents: float = 35.0          # smallest rise and fall that counts as a pull
    reach_cents: float = 60.0         # how far a pull may end from where the teacher's ends
    shallow_ratio: float = 0.6
    wide_ratio: float = 1.6
    pull_tolerance: float = 0.3       # allowed difference in the number of pulls, as a fraction
    missed_ratio: float = 0.35        # time spent on a swara, relative to the expected time
    short_ratio: float = 0.65
    long_ratio: float = 1.5
    min_timing_diff_s: float = 0.08
    min_voiced: float = 0.5           # below this we say "unclear" instead of guessing
    different_phrase_ratio: float = 0.6


DEFAULT = Config()
