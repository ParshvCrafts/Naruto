// sign-refinement.js — geometric rules for the look-alike seals.
//
// Tiger (2) and Ram (7) are the same hand shape; in Ram the left hand sits higher. The network
// gets each hand re-centred on its own wrist, so that offset is erased before it ever sees the
// frame: it can say "Tiger or Ram" but not which, and it is often confidently wrong (3 of 5
// Tiger recordings came back as Ram at ≥ 0.97). So for this pair geometry always decides, and the
// confidence is the network's total belief in the pair.
//
// If neither index finger points up it cannot be either of them, so the network's next best
// guess is used (it mistook Serpent for Ram about half the time on recordings it had not seen).
//
// Serpent (5) and Dragon (4) differ in shape, which the network does see. Rules only step in
// when it is unsure (confidence < CONF_PASSTHROUGH):
//   Serpent: fingertips below the knuckles on both hands, left pinky not deeply curled
//   Dragon:  left pinky curled far below its knuckle
// Thresholds come from 20 recordings (5 per seal, landmark-collector/, 2026-04-18), one person.
import { REFINE } from './config.js';
import { log } from './log.js';

const DRAGON = 4, SERPENT = 5, TIGER = 2, RAM = 7;
const CONFUSED = new Set([TIGER, DRAGON, SERPENT, RAM]);
const TIP_IDX  = [8, 12, 16, 20];   // index, middle, ring, pinky fingertips
const MCP_IDX  = [5,  9, 13, 17];   // corresponding knuckles

export default class SignRefinement {
  /**
   * @param {number} classId          network's top class (0–13)
   * @param {number} confidence       its probability
   * @param {Array<{x,y,z}>|null} rightLmks  21 raw right-hand landmarks
   * @param {Array<{x,y,z}>|null} leftLmks   21 raw left-hand landmarks
   * @param {ArrayLike<number>|null} [probabilities]  all class probabilities
   * @param {number} [aspect]  camera width / height
   * @returns {{ classId: number, confidence: number }}
   */
  refine(classId, confidence, rightLmks, leftLmks, probabilities = null, aspect = 1) {
    const same = { classId, confidence };
    if (!CONFUSED.has(classId)) return same;
    if (!(rightLmks?.length >= 21 && leftLmks?.length >= 21)) return same;

    let refined = same;
    if ((classId === TIGER || classId === RAM) && probabilities &&
        !_indexRaised(rightLmks, aspect) && !_indexRaised(leftLmks, aspect)) {
      refined = _bestOther(probabilities);
    }
    if (refined === same && confidence < REFINE.CONF_PASSTHROUGH) {
      if (_isSerpentDir(rightLmks) && _isSerpentDir(leftLmks) && _hasSerpentPinky(leftLmks)) refined = { classId: SERPENT, confidence };
      else if (_isDragonPinky(leftLmks)) refined = { classId: DRAGON, confidence };
    }
    if (refined.classId === TIGER || refined.classId === RAM) {
      refined = {
        classId: ramLift(rightLmks, leftLmks, aspect) > REFINE.RAM_LIFT ? RAM : TIGER,
        confidence: probabilities ? Math.min(1, probabilities[TIGER] + probabilities[RAM]) : confidence,
      };
    }
    if (refined.classId !== classId) {
      log.throttled('refine', 1000, `${classId}→${refined.classId} (network ${confidence.toFixed(2)})`);
    }
    return refined;
  }
}

/** Most likely class once Tiger and Ram are ruled out, with probabilities rescaled to match. */
function _bestOther(p) {
  let classId = 13, best = 0, total = 0;
  for (let i = 0; i < p.length; i++) {
    if (i === TIGER || i === RAM) continue;
    total += p[i];
    if (p[i] > best) { best = p[i]; classId = i; }
  }
  return { classId, confidence: total > 0 ? best / total : 0 };
}

const _handLength = (h, aspect) => Math.hypot((h[9].x - h[0].x) * aspect, h[9].y - h[0].y);

function _indexRaised(h, aspect) {
  return h[5].y - h[8].y > REFINE.INDEX_RAISED * _handLength(h, aspect);
}

/** How much higher the left index fingertip is than the right, in hand lengths (so the
 *  distance to the camera doesn't matter). Positive = left higher. */
export function ramLift(R, L, aspect = 1) {
  const size = (_handLength(R, aspect) + _handLength(L, aspect)) / 2;
  return size > 0 ? (R[8].y - L[8].y) / size : 0;
}

function _isSerpentDir(lmks) {
  // Serpent: fingers interlaced pointing DOWN → avg fingertip y > avg MCP y (y↓ = down)
  const avgTipY = _avg(TIP_IDX.map(i => lmks[i].y));
  const avgMcpY = _avg(MCP_IDX.map(i => lmks[i].y));
  return avgTipY > avgMcpY;
}

function _hasSerpentPinky(L) {
  // Serpent left pinky is NOT deeply curled (height_above_mcp = +0.011 to +0.023 → tip near/above MCP).
  // Dragon left pinky IS deeply curled (height = -0.155 → L[20].y = L[17].y + 0.155 > threshold).
  // Converts: height_above_mcp = L[17].y - L[20].y > -SERPENT_PINKY_MAX
  //         = L[20].y < L[17].y + SERPENT_PINKY_MAX
  return L[20].y < L[17].y + REFINE.SERPENT_PINKY_MAX;
}

function _isDragonPinky(L) {
  // Dragon left pinky deeply below MCP: height_above_mcp = -0.149 to -0.160
  // → L[20].y = L[17].y + 0.149..0.160 > DRAGON_PINKY_DEEP (0.10)
  // All others: max curl = -0.051 → L[20].y < L[17].y + 0.06 < 0.10
  return L[20].y > L[17].y + REFINE.DRAGON_PINKY_DEEP;
}

function _avg(arr) { return arr.reduce((s, v) => s + v, 0) / arr.length; }
