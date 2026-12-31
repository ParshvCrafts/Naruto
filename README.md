# Naruto Jutsu — real-time hand-seal recognition in the browser

[![Live demo](https://img.shields.io/badge/demo-try%20it%20live-ff6b00)](https://parshvcrafts.github.io/Naruto/)
[![tests](https://github.com/ParshvCrafts/Naruto/actions/workflows/tests.yml/badge.svg)](https://github.com/ParshvCrafts/Naruto/actions/workflows/tests.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

> Weave Naruto hand seals in front of your webcam and cast the jutsu: Shadow Clones, Rasengan, Chidori,
> the Uchiha Fireball and the Sharingan. Everything runs locally in the browser; no server, no install.

**[Try it live →](https://parshvcrafts.github.io/Naruto/)** (desktop Chrome or Edge, allow the camera; video never
leaves your machine). The seal model was trained mostly on my hands, so if a seal won't register for you, every seal and
gesture also has a keyboard key (table below).

<!-- Hero clip: record with the app's own recorder (see "Recording a demo"), then
     ffmpeg -i demo.mp4 -vf "fps=15,scale=720:-1:flags=lanczos" -loop 0 assets/readme/hero.gif
     and add:  ![Demo](assets/readme/hero.gif)  -->

![Fireball in progress: the detected seal (Boar, 99% confidence) and the 6-seal Fireball sequence with 4 seals done](assets/readme/hud-sequence.png)
<sub>The app's own HUD mid-Fireball: current seal with confidence, and the sequence so far. Captured headlessly with a
simulated camera and keyboard-injected seals, so no hands in frame.</sub>

**What it shows:** a custom-trained hand-sign classifier, a real-time computer-vision pipeline, a
state machine that turns noisy per-frame predictions into deliberate actions, and canvas effects
anchored to your hands, mouth and eyes.

---

## Highlights

- **Custom dataset + model.** A 14-class MLP (TensorFlow.js) over both hands' 3-D landmarks from MediaPipe Holistic,
  trained on 3,206 samples I recorded of my own hands plus 1,464 public photos of other people's. Geometric rules
  separate the look-alike seals (Tiger / Ram / Dragon / Serpent).
- **From noisy frames to intent.** A seal counts after 0.6 seconds of holding, measured in time so it feels the same at
  10 fps and 60 fps. Tracking flicker is tolerated, holding too long is harmless, and a two-step "ready/armed → gesture"
  activation keeps jutsu from firing by accident.
- **Effects anchored to the body.** Lightning, wind and fire drawn in code at the palm (Rasengan, Chidori) or
  the mouth (Fireball), procedural Sharingan eyes on face landmarks, and Shadow Clones built from a live selfie-
  segmentation cutout of you.
- **Built to survive a live demo.** Camera unplugged → automatic reconnect. Camera blocked, offline CDN or missing
  model → a clear on-screen message and a retry. On a slow laptop it drops from 1080p to 720p by itself (only between
  jutsu). Animations run at the same speed at any frame rate.
- **Every gesture has a keyboard fallback** that goes through the same code path, so a demo never depends on one seal.
- **Tested.** Browser test pages for the engine, seal timing, state machine, gesture rules, camera health, recorder and
  trainer data split, the shipped model checked on separately recorded seals, and end-to-end casts of every jutsu with
  a simulated camera. All of it runs in CI on every push.

## Jutsu

| Character | Jutsu | How to cast | Keyboard |
|---|---|---|---|
| Naruto | **Shadow Clone** | Hold the cross seal (Kage Bunshin) for a moment: six clones burst from smoke, some beside you and some behind | `k` |
| Naruto | Release clones | Left hand: index + middle up, others curled | `g` |
| Naruto | **Rasengan** | Release sign with the left hand, then open your right palm; close the fist to end | `g`, then `p` / `p` |
| Sasuke | **Chidori** | Ox → Hare → Monkey, then open your right palm | `2 4 9`, then `p` / `p` |
| Sasuke | **Fireball** | Serpent → Ram → Monkey → Boar → Horse → Tiger, then open your mouth | `6 8 9 = 7 3`, then `m` / `m` |
| Sasuke | **Sharingan** | Automatic when Sasuke is selected | — |

Pick a character first: make two fists, point your left index finger and move it to browse, hold your left palm open
to choose, thumb up to close (keyboard: `c`, arrows, `Enter`). No character = no jutsu.

Other keys: `r` release the active jutsu · `d` demo mode (hides controls, cursor, fps) · `b` cinematic bars ·
`f` fullscreen · `l` debug strip · seal keys `1`–`9`, `0`, `-`, `=` inject seals 0–11.

## Run it

```bash
cd naruto-jutsu
python serve.py            # no-cache local server on port 8765
```

Open **http://localhost:8765/app/** in Chrome or Edge and allow the camera. (Opening the HTML as a `file://` URL
does not work: MediaPipe needs an HTTP origin.) Add `?debug=1` to the URL for the state/fps strip and test hooks.

## How it works

```mermaid
flowchart LR
  CAM[Webcam] --> LOOP[camera-loop.js]
  LOOP --> HOL[MediaPipe Holistic<br/>hands + face + pose]
  HOL --> CLS[detector.js<br/>TF.js MLP, 14 classes]
  CLS --> REF[sign-refinement.js<br/>geometry for look-alikes]
  HOL --> GES[gesture-classifier.js<br/>fists, palms, mouth]
  REF --> ENG[jutsu-engine.js<br/>hold timing + sequences]
  ENG --> ST[app-state.js<br/>mode state machine]
  GES --> ST
  GES --> CAR[character-select.js]
  ST --> FX[effects.js<br/>clones, lightning, fire, Sharingan]
  ST --> HUD[hud.js<br/>signs, sequence, splash]
  FX --> REC[recorder.js<br/>canvas + HUD + SFX → webm]
  HUD --> REC
```

Each frame: Holistic returns hand, face and pose landmarks → each hand is wrist-centred and scale-normalised into a
126-value vector → the MLP predicts a seal → geometric rules settle the look-alikes → the engine counts a seal once it
has been held for 0.6 seconds at ≥ 0.90 confidence (≥ 0.60 for the seal a sequence is waiting for; a wrong seal needs
1.5 seconds to break a sequence) → the state machine (IDLE, CAROUSEL, SEQUENCE,
per-jutsu READY/ARMED, JUTSU_*, RELEASING) decides what may happen next → effects and HUD render on two stacked canvases, scaled by the
real camera resolution. All tunables live in `app/modules/config.js`.

## Training story

- **Data.** I recorded 3,206 live samples of all 14 classes with the in-browser trainer (`/trainer/`), all of my own
  hands. To make it less tied to how I hold a seal, I added hand points from 1,464 public photos of other people making them.
- **Model.** Dense 128 → 64 → 32 → 14 with BatchNorm and dropout, trained in the browser or with an exported Keras
  copy that writes TF.js weights directly.
- **Honest evaluation.** Consecutive webcam frames are nearly identical, so a random train/validation split measures
  memorisation. The trainer validates on the last 15% of each sign's recordings and augments training rows only. A
  harder check trains on my first recordings and the photos, and tests on 1,227 later recordings: 97.1% correct (mean of 5
  runs), counting Tiger and Ram as one seal because geometry splits those. Weakest: Dragon 76%. Without the photos it is
  93.7%. `python landmark-collector/fair_eval.py` reproduces the second number; the photo points are not in this repo.
- **Hard cases.** Tiger and Ram are the same hand shape with one hand higher, and the network cannot see that: each hand
  is centred on its own wrist first. So hand height always decides between them, and if neither index finger points up
  it is neither. The shipped model plus these rules reads all 20 separately recorded Tiger, Ram, Serpent and Dragon
  samples correctly (5 each, my hands).

| ID | Seal | ID | Seal | ID | Seal |
|---|---|---|---|---|---|
| 0 | Rat (子) | 5 | Serpent (巳) | 10 | Dog (戌) |
| 1 | Ox (丑) | 6 | Horse (午) | 11 | Boar (亥) |
| 2 | Tiger (寅) | 7 | Ram (未) | 12 | Shadow Clone |
| 3 | Hare (卯) | 8 | Monkey (申) | 13 | None |
| 4 | Dragon (辰) | 9 | Bird (酉) | | |

![All 12 hand seals](assets/signs/all_hand_signs.webp)

### Train your own model

1. Open **http://localhost:8765/trainer/**, click a sign, press **R**: 3-second countdown, then 4 seconds of capture.
2. Record several takes per sign at different distances and angles until each card shows its target
   (150 per sign, 300 for None: hands at rest, one hand, off-screen).
3. **Train** (shows held-out accuracy), then **Save Model** and put `gesture-model.json` +
   `gesture-model.weights.bin` into `models/`. Reload the app.

## Recording a demo

Click **⏺ Record**, press `d` for demo mode, perform, press `d` again and click **⏹ Stop**. The `.webm` contains
the effects, the HUD and the sound, never the controls bar. Convert for LinkedIn with
`ffmpeg -i in.webm -c:v libx264 -crf 20 -c:a aac out.mp4`.

## Testing

Serve the folder, then open any page in `app/tests/` (for example
`http://localhost:8765/app/tests/test-jutsu-engine.html`); each prints `N passed, M failed`. The pages need no
build step or test framework: plain HTML + ES modules.

To run them all headless (this is what CI does):

```bash
npm i --no-save playwright && npx playwright install chromium
python serve.py &
node tools/run-tests.mjs
```

It also loads the app with a simulated camera and fails on any console error or missing file.
`node tools/run-e2e.mjs` then casts every jutsu in the real app, including Fireball at 6 fps.

## Project layout

```
app/            real-time app: app.js (main loop), modules/ (one concern each), tests/ (browser test pages)
trainer/        in-browser data collection + training (dataset.js holds the split/augment/import logic)
landmark-collector/   raw-landmark recorder for look-alike seals, evaluation and Keras export (browser + Python)
models/         trained model + recorded samples
assets/         seal images, character cards, smoke sprites, effect clips, sounds
tools/          headless test runners used by CI
serve.py        dev server (threaded, keep-alive, no-cache)
```

## Status

- **Verified:** all test pages and end-to-end casts of Shadow Clone, Rasengan, Chidori and Fireball, headless in CI with
  keyboard-injected seals, plus camera-loss, blocked-camera, offline and low-fps recovery.
- **Not verified:** other people's hands at scale, Safari and Firefox, mobile browsers.

## Limitations

- The classifier is trained mostly on one person's hands; other people may need to record their own samples.
- Tracking needs decent front lighting; desktop Chrome or Edge recommended (MediaPipe Holistic is GPU-heavy).
- MediaPipe Holistic is a legacy solution; migrating to `@mediapipe/tasks-vision` is on the roadmap.

## Credits and licences

- Code: MIT (see `LICENSE`). The open-palm distance test follows anime-ar-engine (MIT).
- Libraries (CDN, pinned): MediaPipe Holistic, Selfie Segmentation and drawing utils (Apache-2.0), TensorFlow.js (Apache-2.0).
- Effects: drawn in code (`app/modules/fx-draw.js`), MIT like the rest.
- The hand-seal pictures were made for this project.
- Naruto, its characters and names belong to Masashi Kishimoto / Shueisha / TV Tokyo; they are used
  here for a non-commercial, educational fan project.
