from functools import lru_cache

import numpy as np
import pytest

from analysis.compare import compare
from analysis.pitch import fix_octave_jumps, track
from analysis.segment import segment, swara_name
from analysis.tonic import suggest_student_tonic, suggest_tonic

from .synth import Note, edit, render

SA = 146.8
# S R2 G3(kampita) M1 P(slide in) D2 S'
PHRASE = (Note(0), Note(200), Note(400, 0.9, osc=130, cycles=5), Note(500), Note(700, 0.6, slide_from=-200),
          Note(900), Note(1200, 0.8))


@lru_cache
def tracked(notes, tonic=SA, tempo=1.0, drone=0.0, noise=0.002, seed=0):
    return track(render(notes, tonic, tempo, drone, noise, seed))


def run(student, tonic=SA, **kw):
    kw.setdefault("seed", 1)
    return compare(tracked(PHRASE), SA, tracked(tuple(student), tonic, **kw), tonic)


def test_segments():
    segs = segment(tracked(PHRASE), SA)
    assert [s.movement.kind for s in segs] == ["steady", "steady", "pulled", "steady", "slide", "steady", "steady"]
    assert [s.name for s in segs] == ["S", "R2", "G3", "M1", "P", "D2", "S'"]


def test_one_pluck_sliding_to_a_second_swara():
    segs = segment(tracked((Note(0), Note(400, 0.4), Note(700, 0.4, pluck=False), Note(500))), SA)
    assert [s.name for s in segs] == ["S", "G3", "P", "M1"]


@pytest.mark.parametrize("kw", [
    {}, {"tempo": 1.4}, {"tempo": 0.75}, {"tonic": 164.8}, {"tonic": 123.5}, {"noise": 0.01}, {"drone": 0.01},
], ids=str)
def test_good_playing_has_no_issues(kw):
    report = run(PHRASE, **kw)
    assert report.issues == []
    assert report.same_phrase


def test_slightly_human_playing_has_no_issues():
    rng = np.random.default_rng(3)
    student = [Note(n.cents + rng.uniform(-15, 15), n.dur * rng.uniform(0.88, 1.12), n.osc * rng.uniform(0.85, 1.15),
                    n.cycles, n.slide_from) for n in PHRASE]
    assert run(student).issues == []


@pytest.mark.parametrize("student, expected", [
    (edit(PHRASE, 1, cents=300), (1, "wrong_swara")),
    (edit(PHRASE, 3, cents=550), (3, "off_pitch")),
    (edit(PHRASE, 5, cents=850), (5, "off_pitch")),
    (edit(PHRASE, 2, osc=0, cycles=0, cents=440), (2, "gamaka_missing")),
    (edit(PHRASE, 2, osc=75), (2, "gamaka_shallow")),
    (edit(PHRASE, 2, osc=260), (2, "gamaka_wide")),
    (edit(PHRASE, 2, cycles=3), (2, "gamaka_count")),
    (edit(PHRASE, 4, slide_from=0), (4, "gamaka_missing")),
    (edit(PHRASE, 5, osc=120, cycles=3), (5, "gamaka_added")),
    (edit(PHRASE, 1, dur=1.0), (1, "too_long")),
    (edit(PHRASE, 3, dur=0.25), (3, "too_short")),
    (PHRASE[:3] + PHRASE[4:], (3, "missed")),
    (PHRASE[:1] + PHRASE[2:], (1, "missed")),
], ids=lambda x: "-".join(map(str, x)) if isinstance(x[0], int) else "")
def test_each_mistake_is_found_alone(student, expected):
    assert run(student).issues == [expected]


def test_extra_swara():
    issues = run(PHRASE[:4] + (Note(1000),) + PHRASE[4:]).issues
    assert len(issues) == 1 and issues[0][1] == "extra" and issues[0][0] in (3, 4)


@pytest.mark.parametrize("played", [1, 2, 3])
@pytest.mark.parametrize("taught", [1, 2, 3])
def test_number_of_pulls(taught, played):
    phrase = [tuple(edit(PHRASE, 2, cycles=n, osc=200, dur=0.8)) for n in (taught, played)]
    teacher, student = tracked(phrase[0]), tracked(phrase[1], seed=1)
    assert len(segment(teacher, SA)[2].movement.pulls) == taught
    issues = compare(teacher, SA, student, SA).issues
    assert issues == ([] if taught == played else [(2, "gamaka_count")])


DHA = (Note(700), Note(900, 1.4, osc=(100, 300, 500), cycles=3), Note(700), Note(500, 0.8))


def test_dha_pulled_to_higher_swaras_is_still_dha():
    dha = segment(tracked(DHA), SA)[1]
    assert dha.name == "D2"
    assert [swara_name(p) for p in dha.movement.pulls] == ["N2", "S'", "R2'"]
    assert compare(tracked(DHA), SA, tracked(DHA, seed=1), SA).issues == []


def test_every_pluck_is_found_around_deep_pulls():
    notes = (Note(700, .45), DHA[1], Note(700, .45), Note(500, .45), Note(700, .45), Note(900, .9, osc=300, cycles=2), Note(1200, .8))
    assert [s.name for s in segment(tracked(notes), SA)] == ["P", "D2", "P", "M1", "P", "D2", "S'"]


def test_pull_that_stops_short_names_both_swaras():
    student = tuple(edit(DHA, 1, osc=(100, 100, 500)))
    report = compare(tracked(DHA), SA, tracked(student, seed=1), SA)
    assert report.issues == [(1, "gamaka_shallow")]
    assert report.results[1].issues[0].message == "D2: pull 2 should reach S', yours reached N2."


JUMP = (Note(300), Note(1500, 0.15), Note(300), Note(200), Note(-200), Note(0, 0.8))


def test_quick_octave_jump_is_kept():
    assert [s.name for s in segment(tracked(JUMP), SA)] == ["G2", "G2'", "G2", "R2", ".N2", "S"]
    assert compare(tracked(JUMP), SA, tracked(JUMP, seed=1), SA).issues == []


def test_missed_octave_jump_is_found():
    student = tuple(edit(JUMP, 1, cents=300))
    assert compare(tracked(JUMP), SA, tracked(student, seed=1), SA).issues == [(1, "wrong_swara")]


def test_octave_tracking_errors_are_still_fixed():
    f0 = np.full(100, 200.0)
    f0[40:50] = 400.0
    assert np.allclose(fix_octave_jumps(f0, np.array([10])), 200)
    assert np.allclose(fix_octave_jumps(f0, np.array([40])), f0)


def test_different_phrase_is_flagged():
    other = [Note(1100), Note(800, 0.3), Note(1100), Note(100, 0.3), Note(300), Note(600), Note(100)]
    assert not run(other).same_phrase


def test_tonic_suggestions():
    assert abs(1200 * np.log2(suggest_tonic(tracked(PHRASE)) / SA)) < 25
    s = suggest_student_tonic(tracked(PHRASE), SA, tracked(PHRASE, 164.8))
    assert abs(1200 * np.log2(s / 164.8)) < 15


def test_silence_is_rejected():
    with pytest.raises(ValueError):
        track(np.zeros(16000, dtype=np.float32))
