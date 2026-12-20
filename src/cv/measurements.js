/**
 * FitCheck AI — Calibrated Anthropometric Body Measurement Estimator
 *
 * IMPORTANT: A single 2D RGB camera cannot measure true real-world circumferences
 * without a scale reference. This module:
 *  - Requires a reference height (cm) before presenting values in centimetres.
 *  - Uses MediaPipe 3D worldLandmarks + visibility checks + Ramanujan ellipse
 *    circumference approximations calibrated to the user's reference height.
 *  - Flags confidence levels and explains why any estimate is unreliable.
 */

const LANDMARK = {
  NOSE: 0,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
};

function dist3D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
}

function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpoint(a, b) {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    z: ((a.z || 0) + (b.z || 0)) / 2,
    visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1),
  };
}

/**
 * Ramanujan approximation of ellipse perimeter given full width (a*2) and depth (b*2).
 */
function ellipseCircumference(widthCm, depthCm) {
  const a = widthCm / 2;
  const b = depthCm / 2;
  if (a <= 0 || b <= 0) return 0;
  const h = Math.pow(a - b, 2) / Math.pow(a + b, 2);
  return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function confidenceLabel(score) {
  if (score >= 0.78) return "high";
  if (score >= 0.52) return "moderate";
  return "low";
}

/**
 * Estimate body proportions and calibrated measurements.
 * @param {Array} landmarks - Normalized 2D image landmarks (0..1)
 * @param {Array} worldLandmarks - Metric 3D world landmarks (meters-ish)
 * @param {Object} options
 * @param {number|null} options.referenceHeightCm - Known height in cm for calibration
 * @param {string} options.orientationView - "front" | "left" | "right" | "back"
 */
export function estimateBodyMeasurements(
  landmarks,
  worldLandmarks,
  { referenceHeightCm = null, orientationView = "front" } = {}
) {
  if (!landmarks || landmarks.length < 25) {
    return null;
  }

  const pts =
    worldLandmarks && worldLandmarks.length >= 29 ? worldLandmarks : landmarks;
  const hasWorld = Boolean(worldLandmarks && worldLandmarks.length >= 29);

  const lShoulder = landmarks[LANDMARK.LEFT_SHOULDER];
  const rShoulder = landmarks[LANDMARK.RIGHT_SHOULDER];
  const lHip = landmarks[LANDMARK.LEFT_HIP];
  const rHip = landmarks[LANDMARK.RIGHT_HIP];
  const lKnee = landmarks[LANDMARK.LEFT_KNEE];
  const rKnee = landmarks[LANDMARK.RIGHT_KNEE];
  const lAnkle = landmarks[LANDMARK.LEFT_ANKLE];
  const rAnkle = landmarks[LANDMARK.RIGHT_ANKLE];
  const nose = landmarks[LANDMARK.NOSE];

  const shoulderVis = Math.min(lShoulder.visibility ?? 0.5, rShoulder.visibility ?? 0.5);
  const hipVis = Math.min(lHip.visibility ?? 0.5, rHip.visibility ?? 0.5);
  const legVis = Math.min(
    lKnee?.visibility ?? 0,
    rKnee?.visibility ?? 0,
    lAnkle?.visibility ?? 0,
    rAnkle?.visibility ?? 0
  );
  const fullBodyInFrame =
    (nose?.visibility ?? 0) > 0.5 &&
    legVis > 0.45 &&
    lAnkle.y < 0.99 &&
    rAnkle.y < 0.99 &&
    nose.y > 0.01;

  // Uncalibrated normalized proportions (always transparent, never called cm)
  const normShoulder = dist2D(lShoulder, rShoulder);
  const normHip = dist2D(lHip, rHip);
  const normTorso = dist2D(midpoint(lShoulder, rShoulder), midpoint(lHip, rHip));
  const rawRatios = {
    shoulderToTorso:
      normTorso > 0.02 ? Number((normShoulder / normTorso).toFixed(2)) : null,
    shoulderToHip:
      normHip > 0.02 ? Number((normShoulder / normHip).toFixed(2)) : null,
    normalizedShoulder: Number((normShoulder * 100).toFixed(1)),
    normalizedHip: Number((normHip * 100).toFixed(1)),
  };

  const warnings = [];
  if (orientationView === "left" || orientationView === "right") {
    warnings.push(
      "Side view detected: chest, waist, hip, and shoulder widths are foreshortened. Face the camera directly for reliable calibration."
    );
  }
  if (!fullBodyInFrame) {
    warnings.push(
      "Full body (head to ankles) is not clearly visible in frame. Step back so shoulders, hips, knees, and ankles fit inside the guide."
    );
  }
  if (shoulderVis < 0.6 || hipVis < 0.6) {
    warnings.push(
      "Some torso landmarks have low visibility. Ensure good lighting and avoid baggy outerwear during measurement."
    );
  }

  const parsedHeight = Number(referenceHeightCm);
  const calibrated =
    Number.isFinite(parsedHeight) && parsedHeight >= 110 && parsedHeight <= 230;

  if (!calibrated) {
    warnings.unshift(
      "Uncalibrated: enter your actual height (cm) to unlock calibrated centimetre estimates. Raw normalized values are shown for reference only."
    );
    return {
      calibrated: false,
      referenceHeightCm: null,
      fullBodyInFrame,
      hasWorldLandmarks: hasWorld,
      orientationView,
      rawRatios,
      overallConfidence: 0.25,
      overallConfidenceLabel: "low",
      warnings,
      metrics: {
        height: null,
        shoulder: null,
        chest: null,
        waist: null,
        hip: null,
        armLength: null,
        legLength: null,
      },
      detectedRegions: {
        shoulders: shoulderVis > 0.55,
        chest: shoulderVis > 0.55 && hipVis > 0.5,
        waist: hipVis > 0.5,
        hips: hipVis > 0.55,
        arms:
          (landmarks[LANDMARK.LEFT_WRIST]?.visibility ?? 0) > 0.45 &&
          (landmarks[LANDMARK.RIGHT_WRIST]?.visibility ?? 0) > 0.45,
        legs: legVis > 0.45,
      },
    };
  }

  // Compute skeleton-based height scale in world/normalized space
  const wLShoulder = pts[LANDMARK.LEFT_SHOULDER];
  const wRShoulder = pts[LANDMARK.RIGHT_SHOULDER];
  const wLHip = pts[LANDMARK.LEFT_HIP];
  const wRHip = pts[LANDMARK.RIGHT_HIP];
  const wLKnee = pts[LANDMARK.LEFT_KNEE];
  const wRKnee = pts[LANDMARK.RIGHT_KNEE];
  const wLAnkle = pts[LANDMARK.LEFT_ANKLE];
  const wRAnkle = pts[LANDMARK.RIGHT_ANKLE];
  const wLElbow = pts[LANDMARK.LEFT_ELBOW];
  const wRElbow = pts[LANDMARK.RIGHT_ELBOW];
  const wLWrist = pts[LANDMARK.LEFT_WRIST];
  const wRWrist = pts[LANDMARK.RIGHT_WRIST];
  const wNose = pts[LANDMARK.NOSE];

  const shoulderMid = midpoint(wLShoulder, wRShoulder);
  const hipMid = midpoint(wLHip, wRHip);

  // Estimate full standing height from nose-to-ankle span plus cranial/foot offset (~12%)
  const headToShoulder = dist3D(wNose, shoulderMid);
  const torsoLen = dist3D(shoulderMid, hipMid);
  const leftLegLen = dist3D(wLHip, wLKnee) + dist3D(wLKnee, wLAnkle);
  const rightLegLen = dist3D(wRHip, wRKnee) + dist3D(wRKnee, wRAnkle);
  const avgLegLen = (leftLegLen + rightLegLen) / 2;

  let modelBodyHeightUnits;
  let scaleSource;
  let scaleConfidenceBase;

  if (fullBodyInFrame && avgLegLen > 0.05) {
    // Nose-to-ankle ≈ 87% of total stature; add ~13% for skull crown + ankle-to-floor
    modelBodyHeightUnits = (headToShoulder + torsoLen + avgLegLen) / 0.87;
    scaleSource = "full-body-height";
    scaleConfidenceBase = hasWorld ? 0.82 : 0.68;
  } else {
    // Upper-body fallback using average anthropometric torso ≈ 29.5% of stature
    modelBodyHeightUnits = torsoLen > 0.04 ? torsoLen / 0.295 : null;
    scaleSource = "torso-ratio-fallback";
    scaleConfidenceBase = 0.44;
    warnings.push(
      "Using upper-body torso ratio fallback because ankles are out of frame — expect larger error (±5–8 cm)."
    );
  }

  if (!modelBodyHeightUnits || modelBodyHeightUnits <= 0.02) {
    return null;
  }

  const cmPerUnit = parsedHeight / modelBodyHeightUnits;
  const frontFactor =
    orientationView === "front" || orientationView === "back" ? 1 : 0.55;

  // Shoulder breadth (biacromial joint distance + soft tissue deltoid allowance ~1.12x)
  const rawShoulderSpan = hasWorld
    ? dist3D(wLShoulder, wRShoulder)
    : dist2D(lShoulder, rShoulder);
  const shoulderCm = clamp(rawShoulderSpan * cmPerUnit * 1.12, 30, 62);
  const shoulderConf = clamp(
    scaleConfidenceBase * shoulderVis * frontFactor,
    0.2,
    0.9
  );

  // Chest circumference: slightly wider than torso core, elliptical depth ratio ~0.68
  const chestWidthCm = shoulderCm * 0.84;
  const chestDepthCm = chestWidthCm * 0.68;
  const chestCm = clamp(ellipseCircumference(chestWidthCm, chestDepthCm), 68, 150);
  const chestConf = clamp(shoulderConf * 0.82, 0.2, 0.78);

  // Hip breadth (trochanteric landmark spacing + soft tissue outer contour ~1.34x)
  const rawHipSpan = hasWorld ? dist3D(wLHip, wRHip) : dist2D(lHip, rHip);
  const hipWidthCm = clamp(rawHipSpan * cmPerUnit * 1.34, 24, 52);
  const hipDepthCm = hipWidthCm * 0.72;
  const hipCm = clamp(ellipseCircumference(hipWidthCm, hipDepthCm), 74, 155);
  const hipConf = clamp(scaleConfidenceBase * hipVis * frontFactor * 0.78, 0.2, 0.76);

  // Waist circumference: interpolated between ribcage & hip (lowest confidence from 2D photo)
  const waistWidthCm = chestWidthCm * 0.44 + hipWidthCm * 0.56 - 2.2;
  const waistDepthCm = waistWidthCm * 0.7;
  const waistCm = clamp(ellipseCircumference(waistWidthCm, waistDepthCm), 54, 145);
  const waistConf = clamp(Math.min(chestConf, hipConf) * 0.78, 0.2, 0.68);

  // Arm & leg lengths (when visible)
  const armVis = Math.min(
    landmarks[LANDMARK.LEFT_WRIST]?.visibility ?? 0,
    landmarks[LANDMARK.RIGHT_WRIST]?.visibility ?? 0
  );
  const leftArm = dist3D(wLShoulder, wLElbow) + dist3D(wLElbow, wLWrist);
  const rightArm = dist3D(wRShoulder, wRElbow) + dist3D(wRElbow, wRWrist);
  const armCm =
    armVis > 0.45
      ? Number(clamp(((leftArm + rightArm) / 2) * cmPerUnit, 42, 86).toFixed(1))
      : null;

  const legCm =
    fullBodyInFrame && avgLegLen > 0.05
      ? Number(clamp(avgLegLen * cmPerUnit, 60, 122).toFixed(1))
      : null;

  // Suppress false precision warning
  warnings.push(
    "Single-camera circumferences (chest, waist, hip) are estimated using anatomical ellipse ratios (±3–6 cm). Confirm with a tape measure or manual override for exact sizing."
  );

  const metrics = {
    height: {
      valueCm: Number(parsedHeight.toFixed(1)),
      confidence: 1,
      confidenceLabel: "reference",
      source: "user-reference",
      note: "User-entered reference height used for calibration.",
    },
    shoulder: {
      valueCm: Number(shoulderCm.toFixed(1)),
      confidence: Number(shoulderConf.toFixed(2)),
      confidenceLabel: confidenceLabel(shoulderConf),
      source: scaleSource,
      note: "Biacromial joint distance + soft-tissue allowance.",
    },
    chest: {
      valueCm: Number(chestCm.toFixed(1)),
      confidence: Number(chestConf.toFixed(2)),
      confidenceLabel: confidenceLabel(chestConf),
      source: "ellipse-estimate",
      note: "Estimated via ellipse perimeter from torso breadth.",
    },
    waist: {
      valueCm: Number(waistCm.toFixed(1)),
      confidence: Number(waistConf.toFixed(2)),
      confidenceLabel: confidenceLabel(waistConf),
      source: "ellipse-estimate",
      note: "Interpolated mid-torso estimate; loose clothing reduces accuracy.",
    },
    hip: {
      valueCm: Number(hipCm.toFixed(1)),
      confidence: Number(hipConf.toFixed(2)),
      confidenceLabel: confidenceLabel(hipConf),
      source: "ellipse-estimate",
      note: "Trochanter spacing scaled by anatomical depth ratio.",
    },
    armLength: armCm
      ? {
          valueCm: armCm,
          confidence: Number(clamp(scaleConfidenceBase * armVis * 0.85, 0.25, 0.8).toFixed(2)),
          confidenceLabel: confidenceLabel(scaleConfidenceBase * armVis * 0.85),
          source: scaleSource,
          note: "Shoulder to wrist joint sum.",
        }
      : null,
    legLength: legCm
      ? {
          valueCm: legCm,
          confidence: Number(clamp(scaleConfidenceBase * legVis * 0.85, 0.25, 0.8).toFixed(2)),
          confidenceLabel: confidenceLabel(scaleConfidenceBase * legVis * 0.85),
          source: scaleSource,
          note: "Hip to ankle joint sum.",
        }
      : null,
  };

  const overallConfidence = Number(
    (
      (shoulderConf + chestConf + waistConf + hipConf) /
      4
    ).toFixed(2)
  );

  return {
    calibrated: true,
    referenceHeightCm: parsedHeight,
    fullBodyInFrame,
    hasWorldLandmarks: hasWorld,
    orientationView,
    scaleSource,
    rawRatios,
    overallConfidence,
    overallConfidenceLabel: confidenceLabel(overallConfidence),
    warnings,
    metrics,
    detectedRegions: {
      shoulders: shoulderVis > 0.55,
      chest: shoulderVis > 0.55 && hipVis > 0.5,
      waist: hipVis > 0.5,
      hips: hipVis > 0.55,
      arms: armVis > 0.45,
      legs: legVis > 0.45,
    },
  };
}
