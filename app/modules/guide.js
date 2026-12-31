// guide.js — decides what the interface says at every moment. No DOM and no drawing: the page
// (hud.js) and the recording (clip-hud.js) both show the result of guideView(), so they always agree.
import { ENGINE, RASENGAN, CHIDORI, MOUTH, SEQUENCES, GUIDE } from './config.js';
import { Mode } from './app-state.js';

const NONE = ENGINE.NONE_CLASS, CLONE = ENGINE.SHADOW_CLONE_CLASS, TWO_FINGERS = ENGINE.RELEASE_CLASS;

/** Every hand shape a jutsu can start with. Index = classId. `key` holds it from the keyboard. */
export const SEALS = Object.freeze([
  ['Rat', 'rat', '1'], ['Ox', 'ox', '2'], ['Tiger', 'tiger', '3'], ['Hare', 'hare', '4'],
  ['Dragon', 'dragon', '5'], ['Serpent', 'serpent', '6'], ['Horse', 'horse', '7'], ['Ram', 'ram', '8'],
  ['Monkey', 'monkey', '9'], ['Bird', 'bird', '0'], ['Dog', 'dog', '-'], ['Boar', 'boar', '='],
  ['Clone', 'shadow_clone', 'k'], null, ['Two fingers', 'release', 'g'],
].map(s => s && Object.freeze({ name: s[0], pic: `signs/${s[1]}.webp`, key: s[2] })));

const PALM = { pic: 'gestures/palm_right.webp', say: 'Open your right palm', key: 'p' };

/** Each jutsu: the shapes to hold, the gesture that fires it (`cast`), how to stop it (`end`). */
export const JUTSU = Object.freeze({
  shadowClone: { name: 'Shadow Clone', who: 'naruto', seals: [CLONE], modes: [Mode.JUTSU_SHADOW_CLONE],
    end: { say: 'Left hand, two fingers up to stop', pic: 'signs/release.webp', key: 'g' } },
  rasengan: { name: 'Rasengan', who: 'naruto', seals: [TWO_FINGERS], ready: Mode.RASENGAN_ARMED, readyMs: RASENGAN.ARMED_TIMEOUT_MS,
    modes: [Mode.JUTSU_RASENGAN], cast: PALM, end: { say: 'Close your hand to stop', key: 'p' } },
  chidori: { name: 'Chidori', who: 'sasuke', seals: SEQUENCES.chidori, ready: Mode.CHIDORI_READY, readyMs: CHIDORI.READY_TIMEOUT_MS,
    modes: [Mode.JUTSU_CHIDORI], cast: PALM, end: { say: 'Close your hand to stop', key: 'p' } },
  fireball: { name: 'Fireball', who: 'sasuke', seals: SEQUENCES.fireball, ready: Mode.FIREBALL_READY, readyMs: MOUTH.READY_TIMEOUT_MS,
    modes: [Mode.JUTSU_FIREBALL], cast: { pic: 'gestures/mouth_open.webp', say: 'Open your mouth wide', key: 'm' },
    end: { say: 'Close your mouth to stop', key: 'm' } },
});

/** The jutsu of one character, easiest first: that is the order they are taught in. */
export const jutsuOf = who => Object.keys(JUTSU).filter(id => JUTSU[id].who === who);

/** Keeps a label steady: it changes only after several frames in a row agree. */
export class SteadySeal {
  constructor(frames = GUIDE.STEADY_FRAMES) { this._frames = frames; this.value = NONE; this._next = NONE; this._count = 0; }
  step(classId) {
    if (classId === this.value) { this._next = classId; this._count = 0; return this.value; }
    if (classId === this._next) this._count++; else { this._next = classId; this._count = 1; }
    if (this._count >= this._frames) { this.value = classId; this._count = 0; }
    return this.value;
  }
}

/**
 * Remembers which jutsu is being taught. It follows the player: starting another jutsu
 * switches to it, and after a cast it moves on to one they have not tried yet.
 */
export class Coach {
  constructor() { this.focus = null; this._who = null; this._done = new Set(); this._was = Mode.BOOT; this._noticeAt = -Infinity; }

  pick(id) { if (JUTSU[id]?.who === this._who) this.focus = id; }
  step(delta) {
    const all = jutsuOf(this._who);
    if (all.length) this.focus = all[(all.indexOf(this.focus) + delta + all.length) % all.length];
  }
  /** Has every jutsu of this character been cast? */
  get finished() { return !!this._who && jutsuOf(this._who).every(id => this._done.has(id)); }

  update({ who, mode, seqName, hold, now }) {
    if (who !== this._who) { this._who = who; this.focus = jutsuOf(who)[0] ?? null; this._noticeAt = -Infinity; }
    if (mode !== this._was) {
      if (this._was === Mode.SEQUENCE && mode === Mode.IDLE) this._noticeAt = now;   // timed out or a wrong seal
      if (mode === Mode.IDLE && this._casting) {
        this._done.add(this._casting);
        this.focus = jutsuOf(who).find(id => !this._done.has(id)) ?? this._casting;
      }
      if (mode === Mode.IDLE) this._casting = null;
      this._was = mode;
    }
    const running = Object.keys(JUTSU).find(id => JUTSU[id].modes.includes(mode));
    if (running) this._casting = running;
    const shown = running ?? Object.keys(JUTSU).find(id => JUTSU[id].ready === mode) ?? (mode === Mode.SEQUENCE ? seqName : null);
    if (shown) this.focus = shown;
    else if (mode === Mode.IDLE && hold.ratio > GUIDE.FOLLOW_RATIO) {
      const started = jutsuOf(who).find(id => JUTSU[id].seals[0] === hold.classId);
      if (started) this.focus = started;
    }
    return { focus: this.focus, lost: now - this._noticeAt < GUIDE.NOTICE_MS, finished: this.finished };
  }
}

/**
 * What to show now.
 * @param {{mode:string, who:string|null, coach:{focus:string|null,lost?:boolean,finished?:boolean}, done?:number,
 *   hold:{classId:number,ratio:number}, seen?:number, hands?:boolean, keys?:boolean, waiting?:false|'camera'|'loading', letterbox?:boolean}} s
 *   done = seals already counted, seen = the shape the tracker reads now, keys = playing by keyboard,
 *   waiting = 'camera' (not on yet) or 'loading' (hand tracking), or false
 * @returns {{phase:'off'|'learn'|'ready'|'cast', id?:string, name?:string, ...}}
 */
export function guideView({ mode, who, coach, done = 0, hold, seen = NONE, hands = true, keys = false, waiting = false, letterbox = false }) {
  const j = JUTSU[coach.focus];
  if (!j || !who || mode === Mode.CAROUSEL) return { phase: 'off', who, letterbox };
  const base = { id: coach.focus, name: j.name, who, letterbox };

  if (j.modes.includes(mode) || mode === Mode.RELEASING) {
    return { ...base, phase: 'cast', leaving: mode === Mode.RELEASING, end: j.end, endKey: keys ? j.end.key : null };
  }
  const steps = (state) => j.seals.map((id, i) => ({ id, ...SEALS[id], state: state(i) }));
  if (j.ready === mode) {
    return { ...base, phase: 'ready', steps: steps(() => 'done'), pic: j.cast.pic, say: j.cast.say, key: keys ? j.cast.key : null, readyMs: j.readyMs };
  }

  const at = mode === Mode.SEQUENCE ? Math.min(done, j.seals.length - 1) : 0;
  const now = j.seals[at], seal = SEALS[now];
  // Two fingers arm the Rasengan sooner than the engine's own meter counts a seal.
  const scale = now === TWO_FINGERS ? ENGINE.HOLD_MS / RASENGAN.ARM_HOLD_MS : 1;
  const fill = hold.classId === now ? Math.min(1, hold.ratio * scale) : 0;

  let hint;
  if (waiting) hint = waiting === 'camera' ? 'This is your first seal' : 'Practise it while hand tracking loads';
  else if (keys) hint = fill > 0 ? 'Holding' : `Press ${seal.key.toUpperCase()} or click the picture`;
  else if (fill > 0) hint = 'Hold it until the name fills';
  else if (coach.lost) hint = `Too slow or a wrong seal. Start again with ${seal.name}`;
  else if (!hands) hint = now === TWO_FINGERS ? 'Raise your left hand' : 'Bring both hands into the picture';
  else if (seen !== NONE && seen !== now && seen !== j.seals[at - 1] && SEALS[seen]) hint = `That looks like ${SEALS[seen].name}. Check the picture`;
  else if (mode === Mode.IDLE && coach.finished) hint = 'Make two fists to change ninja';
  else hint = now === TWO_FINGERS ? 'Copy this with your left hand' : 'Copy this with both hands';

  return { ...base, phase: 'learn', started: mode === Mode.SEQUENCE, others: mode === Mode.IDLE ? jutsuOf(who).filter(id => id !== coach.focus) : [],
    steps: steps(i => i < at ? 'done' : i === at ? 'now' : 'todo'), pic: seal.pic, label: seal.name, key: seal.key, fill, hint };
}
