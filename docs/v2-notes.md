# Fit Loop – v2 notes (Nov 2026)

- Served by GitHub Pages from branch `main`, folder `/`.
- Storage: per browser (localStorage) + JSON export/import.
- **Main mode is video.** Live detection kept failing in a real room; the live view is kept as "experimental".
- **Working set-up: analyse on a computer in Chrome.** Phone videos are often HEVC: Firefox does not play them, Chrome and Edge usually do.
- Real photos and clips used for testing stay local in `test/real/` and are git-ignored.

## Video mode
- Flow: film or pick a video → slider to a sharp frame (already pedalling, not while getting on) → tap one sticker (colour, relearned from all stickers found) → tap each sticker once (hip, knee, ankle, foot required; shoulder, elbow, wrist optional) → analysis of up to 40 s at 1280 px long side → result with review slider, share of frames followed, measurements, next change, save, "Diagnostic" file.
- Tracking: each named sticker is searched only near its predicted position, at a loose tolerance (1.7), with its own colour strength learned where it was tapped; the foot is kept ahead of the ankle. The knee is rebuilt from hip and ankle where its sticker is missing (dashed circle).
- Reliability gate: hip, ankle and foot on at least 70 % of frames; knee seen on at least 15 % and complete with rebuilding. Otherwise measurements and recommendation are hidden.
- Diagnostic file: naming frame, colour model, taps, every tracked position, user agent. It contains a picture of the rider: do not commit it.

## Real tests
- Real 1080p60 clip: 96–100 % of frames followed on every sticker in desktop Chrome.
- Open problem: the same kind of clip gives much worse tracking in phone browsers (Chrome Android about 90 % with the knee at 40 %; Brave Android about 70 % upper body and 20 % legs). Not reproduced on desktop, even with a slowed CPU, dull colours or stretched contrast. Next step: a diagnostic file from Chrome Android.

## Sticker placement
- The hip sticker goes on the greater trochanter (rotate the foot in and out to find it). A few centimetres too low invalidates the knee and hip angles.
- Mark the spots so that later videos are comparable.
- Neon green, about 2 cm, light aimed at legs and feet. Red matches skin and wood; blue cannot be separated from navy shorts.

## Colour rule
- Pixels match on sticker hue plus colour strength ≥ max(0.11, 0.45 × sticker strength) + 6/brightness, with a brightness floor. Dark, nearly grey objects carry a faint colour cast from camera noise; letting them in made the count jump from 0 to 40.

## Not validated
- Phone browsers, and the target ranges (starting values, no source checked).
