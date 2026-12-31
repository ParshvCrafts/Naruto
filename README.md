# Naruto Jutsu: real-time hand-seal recognition in the browser

[![Live demo](https://img.shields.io/badge/demo-try%20it%20live-ff6b00)](https://parshvcrafts.github.io/Naruto/)
[![tests](https://github.com/ParshvCrafts/Naruto/actions/workflows/tests.yml/badge.svg)](https://github.com/ParshvCrafts/Naruto/actions/workflows/tests.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[![Start screen: Cast jutsu with your hands, with Naruto on orange and Sasuke on violet, each with a start button](assets/readme/start.jpg)](https://parshvcrafts.github.io/Naruto/)

> Make real Naruto hand seals in front of your webcam and cast the jutsu: Shadow Clone, Rasengan, Chidori and
> Fireball. Everything runs in the browser; no server, no install.

**[Try it live](https://parshvcrafts.github.io/Naruto/)** (desktop Chrome or Edge; your video never leaves your computer).
Pick a ninja and the app shows you the first seal. No camera, or a seal that won't register? Everything also works with
the keyboard and mouse.

![Mid-Fireball: the seal to copy, its name filling while it is held, and three of six seals done](assets/readme/guide.jpg)
![The Chidori in an open palm, with its name on a slanted title card](assets/readme/chidori.jpg)
<sub>All pictures are the real app. In these two the camera is simulated: the person is a generated picture and the seals were pressed on the keyboard.</sub>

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
- **Teaches itself.** One big picture shows the next seal, its name fills while you hold it, and a short line says what is
  missing ("Bring both hands into the picture", "That looks like Tiger"). After each cast it moves on to a jutsu you
  have not tried.
- **Built to survive a live demo.** Camera unplugged: it reconnects by itself. Camera blocked, missing or offline: a clear
  message, a retry, and a drawn figure to play with instead. Graphics driver crashed: hand tracking is rebuilt by itself, or
  the app says how to get graphics back. On a slow laptop it drops from 1080p to 720p by itself (only between
  jutsu). Animations run at the same speed at any frame rate.
- **Every gesture has a keyboard fallback** that goes through the same code path, so a demo never depends on one seal.
- **Tested.** Browser test pages for the engine, seal timing, state machine, gesture rules, camera health, recorder and
  trainer data split, the shipped model checked on separately recorded seals, and end-to-end casts of every jutsu with
  a simulated camera. All of it runs in CI on every push.

## Jutsu

| Character | Jutsu | How to cast | Keyboard |
|---|---|---|---|
| Naruto | **Shadow Clone** | Hold the Clone seal for a moment: six clones burst from smoke, some beside you and some behind | `k` |
| Naruto | Send the clones away | Left hand: index and middle finger up, others curled | `g` |
| Naruto | **Rasengan** | The same two fingers, then open your right palm; close the hand to end it | `g`, then `p` / `p` |
| Sasuke | **Chidori** | Ox, Hare, Monkey, then open your right palm | `2 4 9`, then `p` / `p` |
| Sasuke | **Fireball** | Serpent, Ram, Monkey, Boar, Horse, Tiger, then open your mouth | `6 8 9 = 7 3`, then `m` / `m` |
| Sasuke | **Sharingan** | By itself while you play Sasuke | |

To change ninja, make two fists, point with your left hand and move it to the other side, then hold that hand open. Or
press `c`, an arrow and `Enter`, or click the portrait at the top right.

Other keys: left and right arrows change the jutsu being taught · `r` ends a jutsu · `s` sound · `h` help · `d` hides the
buttons for filming · `b` cinema bars · `f` full screen · `l` state and frame rate · `1`–`9`, `0`, `-`, `=` are seals 0–11.

## Run it

```bash
cd naruto-jutsu
python serve.py            # no-cache local server on port 8765
```

Open **http://localhost:8765/app/** in Chrome or Edge, pick a ninja and allow the camera. (Opening the HTML as a `file://` URL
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
  ST --> GUI[guide.js<br/>what to show now]
  GUI --> HUD[hud.js<br/>the page]
  GUI --> CLIP[clip-hud.js<br/>the same, for recordings]
  FX --> REC[recorder.js<br/>picture + guide + sound → webm]
  CLIP --> REC
```

Each frame: Holistic returns hand, face and pose landmarks → each hand is wrist-centred and scale-normalised into a
126-value vector → the MLP predicts a seal → geometric rules settle the look-alikes → the engine counts a seal once it
has been held for 0.6 seconds at ≥ 0.90 confidence (≥ 0.60 for the seal a sequence is waiting for; a wrong seal needs
1.5 seconds to break a sequence) → the state machine (IDLE, CAROUSEL, SEQUENCE,
per-jutsu READY/ARMED, JUTSU_*, RELEASING) decides what may happen next → effects are drawn on a canvas
at camera resolution, and the guide is ordinary HTML on top, so its text is sharp on any screen. All tunables live in `app/modules/config.js`.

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
| 0 | Rat | 5 | Serpent | 10 | Dog |
| 1 | Ox | 6 | Horse | 11 | Boar |
| 2 | Tiger | 7 | Ram | 12 | Clone |
| 3 | Hare | 8 | Monkey | 13 | None |
| 4 | Dragon | 9 | Bird | | |

![All 12 hand seals](assets/signs/all_hand_signs.webp)

### Train your own model

1. Open **http://localhost:8765/trainer/**, pick a seal, press **R**: 3 seconds to get ready, then 4 seconds of recording.
2. Record several takes per seal at different distances and angles until each card shows its target
   (150 per seal, 300 for "No seal": hands at rest, one hand, out of the picture).
3. **Train** (shows accuracy on held-out samples), then **Save the model** and put `gesture-model.json` +
   `gesture-model.weights.bin` into `models/`. Reload the app.

## Recording a demo

Click **Record**, press `d` to hide the buttons, perform, press `d` again and click **Stop**. The clip has the picture, the
effects, the seals and the sound, but no buttons or key names. To turn it into MP4:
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
`node tools/run-e2e.mjs` then plays the real app: a first visit, every jutsu (Fireball at 6 fps), the whole game by mouse
without a camera, a blocked, missing and unplugged camera, offline, a browser whose graphics are off or crash while playing
(with the real tracker), and a recording that must contain the guide. Any popup fails the run.

## Project layout

```
app/            real-time app: app.js (main loop), modules/ (one concern each), tests/ (browser test pages)
trainer/        in-browser data collection + training (dataset.js holds the split/augment/import logic)
landmark-collector/   raw-landmark recorder for look-alike seals, evaluation and Keras export (browser + Python)
models/         trained model + recorded samples
assets/         seal and gesture pictures, character pictures, sounds
tools/          headless test runners used by CI
serve.py        dev server (threaded, keep-alive, no-cache)
```

## Status

- **Verified:** all test pages and end-to-end casts of Shadow Clone, Rasengan, Chidori and Fireball, headless in CI with
  keyboard-injected seals, plus camera-loss, blocked-camera, offline, graphics-crash and low-fps recovery.
- **Not verified:** other people's hands at scale, Safari and Firefox, mobile browsers.

## Limitations

- The classifier is trained mostly on one person's hands; other people may need to record their own samples.
- Tracking needs decent front lighting; desktop Chrome or Edge recommended (MediaPipe Holistic is GPU-heavy).
- MediaPipe Holistic is a legacy solution; migrating to `@mediapipe/tasks-vision` is on the roadmap.

## Credits and licences

- Code: MIT (see `LICENSE`). The open-palm distance test follows anime-ar-engine (MIT).
- Libraries (CDN, pinned): MediaPipe Holistic, Selfie Segmentation and drawing utils (Apache-2.0), TensorFlow.js (Apache-2.0).
- Fonts: Dela Gothic One and M PLUS 1 (SIL Open Font License, texts in `app/fonts/`).
- Effects: drawn in code (`app/modules/fx-draw.js`), MIT like the rest.
- The hand-seal and gesture pictures were made for this project.
- Naruto, its characters and names belong to Masashi Kishimoto / Shueisha / TV Tokyo; they are used
  here for a non-commercial, educational fan project.
