# fit-loop
A bike-fitting web app that measures a rider's position from a video.

Put same-coloured stickers on the rider's joints, film from the side on the trainer, then tap each sticker once. The app follows them through the video, measures the position over each pedal stroke and suggests one change at a time.

## Use
Open https://tehwit.github.io/fit-loop/ in Chrome, on a computer for now (tracking is still weak in phone browsers), add a rider, then choose a side video. Everything is stored in that browser only (use Export to keep a copy).

## What it does
- Follows 4 to 7 stickers in side view, 4 in front view, and hides the measurements when the tracking is too weak.
- Notices slipping stickers.
- Measures knee extension and flexion, hip, torso, shoulder and elbow angles, ankle movement and knee over pedal; front view measures knee tracking.
- Gets millimetres from the crank length, so no ruler is needed.
- Compares each check with the previous one.
- Experimental live camera view with spoken results.
- French and English.

## Files
- `index.html`, `style.css`, `app.js`, `video.js` – the app (`video.js` is the video mode)
- `core.js` – detection, tracking and measurement (no browser needed)
- `i18n.js` – texts
- `test/` – `node test/test.js` checks the maths on a synthetic rider; `test/e2e.py` (live) and `test/e2e_video.py` (video) run the app in headless Chrome
- `docs/` – design notes and known problems
- `archive/v1/` – the first version

The target ranges are starting values and can be edited per rider. They have not been checked against a source.
