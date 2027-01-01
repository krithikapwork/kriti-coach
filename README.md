# Kriti Coach

Compares a student's recording of a phrase with the teacher's and says which swaras or gamakas differ.

- `analysis/`: pitch tracking, Sa suggestion, swara splitting and comparison. All tolerances are in `config.py`.
- `tests/`: synthesized phrases with known mistakes. Run `pytest`.
- `live/`: the practice page (`index.html`, `app.js`) and the same comparison in JavaScript (`engine.js`). Serve the folder over http://localhost or HTTPS so the microphone works. An optional `sample.mp3` beside it opens first; it is never committed.
- `mock/`: the earlier sample screen, with synthesized players.
- `index.html`: sends visitors of the GitHub Pages site to `live/`.
- `recordings/`: real clips. Never committed.

Setup: `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`

See the detected pitch of a real clip: `python -m analysis.inspect clip.m4a out.png --start 5 --seconds 15`

Test the metronome: `node tests/beat_test.js` and `node tests/beat_page.js`. `live/beat.js` finds the beat and evens the recording out.

Test the page with a simulated microphone: `python -m tests.make_mic_clips <folder>`, then `node tests/live_page.js <folder>` (needs Playwright).
