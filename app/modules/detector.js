// detector.js — Hand sign inference
import { MODEL } from './config.js';
import { withRetry } from './retry.js';
import { log } from './log.js';

const NONE = 13;

export default class Detector {
  constructor() {
    this.model = null;
  }

  /** Load the TF.js model, retrying transient network failures. */
  async load(modelPath, retry) {
    // The network is tiny: the processor reads a seal faster than the graphics card, and keeps working if graphics fail.
    await tf.setBackend('cpu');
    this.model = await withRetry(() => tf.loadLayersModel(modelPath), retry);
    log.info('detector', 'model loaded');
  }

  /**
   * Normalize 21 MediaPipe 3D landmarks to 63-dim Float32Array.
   * @param {number} [aspect]  camera width / height; undoes the stretch relative to the
   *   training camera's shape (see config.js MODEL). Defaults to the training shape.
   */
  normalize(landmarks, aspect = MODEL.TRAIN_ASPECT) {
    const vec = new Float32Array(63);
    if (!landmarks || landmarks.length < 21) return vec;  // zeros for absent hand
    const k = aspect / MODEL.TRAIN_ASPECT;
    const wx = landmarks[0].x, wy = landmarks[0].y, wz = landmarks[0].z;
    // Scale by wrist-to-MCP(middle finger) distance for scale invariance
    const dx = (landmarks[9].x - wx) * k, dy = landmarks[9].y - wy, dz = (landmarks[9].z - wz) * k;
    const scale = Math.sqrt(dx*dx + dy*dy + dz*dz) || 1;
    landmarks.forEach((lm, i) => {
      vec[i*3]   = (lm.x - wx) * k / scale;
      vec[i*3+1] = (lm.y - wy) / scale;
      vec[i*3+2] = (lm.z - wz) * k / scale;
    });
    return vec;
  }

  /** Predict from MediaPipe landmark arrays (or null if hand absent).
   *  Returns { classId: number, confidence: number, probabilities: Float32Array } */
  predict(rightLandmarks, leftLandmarks, aspect) {
    // No model, or no hands to look at: nothing is being signed.
    if (!this.model || (!rightLandmarks && !leftLandmarks)) return { classId: NONE, confidence: 1.0, probabilities: null };
    const right = this.normalize(rightLandmarks, aspect);
    const left  = this.normalize(leftLandmarks, aspect);
    const input = new Float32Array(126);
    input.set(right, 0);
    input.set(left, 63);
    // tf.tidy auto-disposes input tensor + output tensor; dataSync() result is a plain Float32Array (not a tensor)
    const probs = tf.tidy(() => {
      const tensor = tf.tensor2d(input, [1, 126]);   // typed array directly — no per-frame JS array
      return this.model.predict(tensor).dataSync();
    });
    let classId = NONE, confidence = 0;
    probs.forEach((p, i) => { if (p > confidence) { confidence = p; classId = i; } });
    return { classId, confidence, probabilities: probs };
  }
}
