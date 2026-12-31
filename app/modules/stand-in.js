// stand-in.js — a player for people without a camera: a drawn figure that takes the camera's place.
// It delivers the same two things a camera session does, a video stream and a person mask, so every
// jutsu runs through the same code. The keyboard and clicks make the seals.

const W = 1280, H = 720;
const COLOURS = { naruto: '#ff6b00', sasuke: '#b99cff' };

export default class StandIn {
  constructor() {
    this._room = document.createElement('canvas');
    this.mask = document.createElement('canvas');       // opaque where the figure is
    for (const c of [this._room, this.mask]) { c.width = W; c.height = H; }
    this.palm = { x: 0.27, y: 0.54 };                   // camera side: the page shows it mirrored
    this.mouth = { x: 0.5, y: 0.4 };
    this._who = 'naruto';
    const m = this.mask.getContext('2d');
    m.fillStyle = '#fff'; this._figure(m);
  }

  setNinja(who) { this._who = COLOURS[who] ? who : 'naruto'; }

  /** Same signature as getUserMedia. */
  stream() {
    clearInterval(this._timer);
    this._draw();
    this._timer = setInterval(() => this._draw(), 33);   // a still canvas sends no frames
    const s = this._room.captureStream(30);
    s.getVideoTracks()[0].addEventListener('ended', () => clearInterval(this._timer));
    return s;
  }

  _draw() {
    const c = this._room.getContext('2d'), back = COLOURS[this._who];
    c.fillStyle = '#1b1510'; c.fillRect(0, 0, W, H);
    c.fillStyle = back; c.beginPath();                   // one slanted slab, leaning right once mirrored
    c.moveTo(330, 0); c.lineTo(836, 0); c.lineTo(950, H); c.lineTo(444, H); c.fill();
    c.fillStyle = '#f4ebe2'; this._figure(c);
  }

  /** Head, neck, shoulders and a raised palm. */
  _figure(c) {
    c.save();
    c.strokeStyle = c.fillStyle; c.lineCap = c.lineJoin = 'round';
    c.beginPath(); c.ellipse(640, 236, 78, 98, 0, 0, 7); c.fill();
    c.beginPath(); c.moveTo(606, 300); c.lineTo(606, 374); c.bezierCurveTo(560, 412, 462, 410, 436, 500); c.lineTo(436, H); c.lineTo(866, H);
    c.lineTo(850, 500); c.bezierCurveTo(822, 410, 720, 412, 674, 374); c.lineTo(674, 300); c.fill();
    c.lineWidth = 84; c.beginPath(); c.moveTo(478, 486); c.lineTo(392, 676); c.stroke();     // upper arm
    c.lineWidth = 62; c.beginPath(); c.moveTo(386, 680); c.lineTo(350, 462); c.stroke();     // forearm
    c.beginPath(); c.roundRect(304, 352, 84, 100, 30); c.fill();                              // palm
    c.lineWidth = 19;
    for (const [x0, x, y] of [[314, 300, 306], [336, 330, 284], [357, 360, 288], [378, 390, 312]]) { c.beginPath(); c.moveTo(x0, 372); c.lineTo(x, y); c.stroke(); }
    c.beginPath(); c.moveTo(374, 424); c.lineTo(420, 376); c.stroke();                        // thumb
    c.restore();
  }
}
