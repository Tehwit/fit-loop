# Fit Loop – v1 decisions (Nov 2026)

- Platform: phone web app (claude.ai artifact). Video comes from the phone's native camera via a file input (artifacts can't open the camera directly). Data is saved per user in the artifact's private store, with on-device storage as fallback.
- Users: solo self-fit and fitter-with-clients (rider profiles + check history).
- Styles: Road endurance, Road performance, TT/Triathlon; target ranges are editable per rider.
- Measurement: matte neon stickers of one colour on joints. Side view: shoulder, elbow, wrist, hip, knee, ankle, foot (ball). Front view: both kneecaps and both shoes (2nd toe).
- Pipeline: tap one sticker to learn its colour → name each sticker once → optional level line and scale → colour-blob detection + Hungarian-assignment tracking at 640 px → resample to 30 fps → pedal strokes from foot height → per-stroke medians.
- Recommendation order (one change per check): saddle height (≈2.2 mm per degree, max 6 mm) → setback (max 10 mm) → front-end height → reach. Other issues are listed as "later".
- Verified on synthetic video only.
