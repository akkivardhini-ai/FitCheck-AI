/**
 * FitCheck AI — 3D Body Orientation Estimator
 * Uses MediaPipe Pose 3D worldLandmarks (plus facial visibility cues)
 * to classify the user's facing direction into:
 *   "front" | "left" | "right" | "back"
 */

export const VIEW_LABELS = {
  front: "Front View",
  left: "Left Side View",
  right: "Right Side View",
  back: "Back View",
};

/**
 * Estimate torso yaw angle in degrees (-180..180) and discrete view.
 * Positive/negative left/right is reported from the user's camera perspective.
 */
export function estimateOrientation(landmarks, worldLandmarks) {
  if (!landmarks || landmarks.length < 25) {
    return { view: "front", yawDeg: 0, confidence: 0, label: "No pose" };
  }

  const useWorld = worldLandmarks && worldLandmarks.length >= 25;
  const pts = useWorld ? worldLandmarks : landmarks;

  const leftShoulder = pts[11];
  const rightShoulder = pts[12];
  const leftHip = pts[23];
  const rightHip = pts[24];

  const nose = landmarks[0];
  const leftEye = landmarks[2];
  const rightEye = landmarks[5];
  const leftEar = landmarks[7];
  const rightEar = landmarks[8];

  const avgShoulderZ = (leftShoulder.z + rightShoulder.z) / 2;
  // When facing the camera, left shoulder (11) has a larger X than right shoulder (12).
  // Using (left - right) puts neutral front-facing pose at yaw = 0 degrees.
  const dX = leftShoulder.x - rightShoulder.x;
  const dZ = leftShoulder.z - rightShoulder.z;

  // Compute yaw angle from shoulder vector in X-Z plane
  const yawRad = Math.atan2(dZ, dX);
  const yawDeg = (yawRad * 180) / Math.PI;

  // Hip vector stabilizes noisy shoulder yaw
  const hX = leftHip.x - rightHip.x;
  const hZ = leftHip.z - rightHip.z;
  const hipYawDeg = (Math.atan2(hZ, hX) * 180) / Math.PI;
  const blendedYawDeg = useWorld ? yawDeg * 0.72 + hipYawDeg * 0.28 : yawDeg;

  // Check face visibility to distinguish front vs back reliably
  const noseVis = nose?.visibility ?? 0.5;
  const eyesVis = ((leftEye?.visibility ?? 0.5) + (rightEye?.visibility ?? 0.5)) / 2;
  const earsVis = ((leftEar?.visibility ?? 0.5) + (rightEar?.visibility ?? 0.5)) / 2;
  const shoulderSpan2D = Math.hypot(
    landmarks[12].x - landmarks[11].x,
    landmarks[12].y - landmarks[11].y
  );

  // When mirrored/reversed shoulders or low face visibility with ears visible => likely back
  const shouldersReversed = landmarks[11].x < landmarks[12].x;
  const likelyBack =
    (noseVis < 0.35 && eyesVis < 0.35 && earsVis > 0.25) ||
    (shouldersReversed && shoulderSpan2D > 0.12 && noseVis < 0.5);

  let view;
  let confidence;

  if (likelyBack) {
    view = "back";
    confidence = Math.min(0.92, Math.max(0.5, 0.9 - Math.max(noseVis, eyesVis)));
  } else if (shoulderSpan2D < 0.1 || Math.abs(blendedYawDeg) > 48) {
    // Side profile detected via foreshortened shoulder span or strong yaw
    const sideSign =
      (rightShoulder.z < leftShoulder.z ? "right" : "left");
    view = Math.abs(blendedYawDeg) > 135 ? "back" : sideSign;
    confidence = Math.min(
      0.9,
      Math.max(0.52, Math.min(1, Math.abs(blendedYawDeg) / 85))
    );
  } else {
    view = "front";
    confidence = Math.min(
      0.95,
      Math.max(0.55, (1 - Math.abs(blendedYawDeg) / 90) * ((noseVis + eyesVis) / 2))
    );
  }

  return {
    view,
    yawDeg: Number(blendedYawDeg.toFixed(1)),
    shoulderDepthDiff: Number((rightShoulder.z - leftShoulder.z).toFixed(3)),
    avgShoulderZ: Number(avgShoulderZ.toFixed(3)),
    confidence: Number(confidence.toFixed(2)),
    label: VIEW_LABELS[view] || view,
  };
}

/**
 * Simple Exponential Moving Average smoother for yaw angle.
 */
export function smoothValue(prev, next, alpha = 0.28) {
  if (prev === null || prev === undefined || Number.isNaN(prev)) return next;
  return prev * (1 - alpha) + next * alpha;
}
