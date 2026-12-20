/**
 * FitCheck AI — MediaPipe Pretrained Model Loader
 * Manages PoseLandmarker (full with lite fallback) and optional ImageSegmenter
 * for both real-time VIDEO tracking and single-photo IMAGE analysis.
 * All processing runs locally in the user's browser.
 */

import {
  FilesetResolver,
  ImageSegmenter,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";

const WASM_CDN =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm";

const POSE_MODEL_FULL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
const POSE_MODEL_LITE =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const SELFIE_SEGMENTER_MODEL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite";

let visionRuntimePromise = null;
const poseCache = new Map();
const segmenterCache = new Map();

async function getVisionRuntime() {
  if (!visionRuntimePromise) {
    visionRuntimePromise = FilesetResolver.forVisionTasks(WASM_CDN).catch(
      (error) => {
        visionRuntimePromise = null;
        throw error;
      }
    );
  }
  return visionRuntimePromise;
}

export async function getPoseLandmarker(runningMode = "VIDEO") {
  const mode = runningMode === "IMAGE" ? "IMAGE" : "VIDEO";
  if (poseCache.has(mode)) return poseCache.get(mode);

  const vision = await getVisionRuntime();
  let modelName = "pose_landmarker_full";
  let instance;

  try {
    instance = await PoseLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: POSE_MODEL_FULL,
        delegate: "CPU",
      },
      runningMode: mode,
      numPoses: 1,
      minPoseDetectionConfidence: 0.55,
      minPosePresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });
  } catch (fullErr) {
    console.warn("Full pose model failed, falling back to lite:", fullErr);
    modelName = "pose_landmarker_lite";
    instance = await PoseLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: POSE_MODEL_LITE,
        delegate: "CPU",
      },
      runningMode: mode,
      numPoses: 1,
      minPoseDetectionConfidence: 0.55,
      minPosePresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });
  }

  const wrapped = { instance, modelName, mode };
  poseCache.set(mode, wrapped);
  return wrapped;
}

export async function getImageSegmenter(runningMode = "VIDEO") {
  const mode = runningMode === "IMAGE" ? "IMAGE" : "VIDEO";
  if (segmenterCache.has(mode)) return segmenterCache.get(mode);

  try {
    const vision = await getVisionRuntime();
    const instance = await ImageSegmenter.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: SELFIE_SEGMENTER_MODEL,
        delegate: "CPU",
      },
      runningMode: mode,
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });
    const wrapped = { instance, modelName: "selfie_segmenter", mode };
    segmenterCache.set(mode, wrapped);
    return wrapped;
  } catch (err) {
    console.warn("Optional ImageSegmenter unavailable:", err);
    return null;
  }
}

export function disposeVisionModels() {
  poseCache.forEach(({ instance }) => {
    try {
      instance.close?.();
    } catch {
      // Ignore close errors
    }
  });
  poseCache.clear();

  segmenterCache.forEach(({ instance }) => {
    try {
      instance.close?.();
    } catch {
      // Ignore close errors
    }
  });
  segmenterCache.clear();
}
