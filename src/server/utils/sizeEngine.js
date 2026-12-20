/**
 * FitCheck AI — Size Recommendation Engine (CommonJS backend module)
 * Matches estimated/user-provided body measurements (in cm) against
 * brand-specific and product-specific size charts with fit preference adjustment.
 */

const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"];

const FIT_OFFSET_CM = {
  slim: -1.5,
  regular: 0,
  relaxed: 2.5,
  oversized: 4.5,
};

const CATEGORY_WEIGHTS = {
  tshirt: { chest: 0.45, shoulder: 0.3, waist: 0.2, hip: 0.05 },
  shirt: { chest: 0.45, shoulder: 0.3, waist: 0.25 },
  jacket: { chest: 0.5, shoulder: 0.3, waist: 0.2 },
  dress: { chest: 0.35, waist: 0.3, hip: 0.3, shoulder: 0.05 },
  pants: { waist: 0.55, hip: 0.45 },
};

function sanitizeNumber(value) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function scoreMeasurementAgainstRange(value, range) {
  if (!Array.isArray(range) || range.length !== 2) return null;
  const [min, max] = range;
  const mid = (min + max) / 2;
  const halfSpan = Math.max(0.5, (max - min) / 2);

  if (value >= min && value <= max) {
    // Inside range: score near 1.0, highest at center
    const distanceRatio = Math.abs(value - mid) / halfSpan;
    return { penalty: distanceRatio * 0.25, status: "in-range", diffCm: 0 };
  }
  if (value < min) {
    const under = min - value;
    return { penalty: 0.5 + under / 3.0, status: "loose", diffCm: -Number(under.toFixed(1)) };
  }
  const over = value - max;
  // Tighter garments penalized slightly more than loose garments
  return { penalty: 0.65 + over / 2.4, status: "tight", diffCm: Number(over.toFixed(1)) };
}

function recommendSize({
  measurements = {},
  measurementSources = {},
  sizeChart,
  category = "tshirt",
  fitPreference = "regular",
}) {
  if (!sizeChart || !sizeChart.sizes || Object.keys(sizeChart.sizes).length === 0) {
    return {
      recommendedSize: null,
      confidence: 0,
      uncertainty: "high",
      incomplete: true,
      reasons: ["No size chart provided for this product or brand."],
      alternatives: [],
      fitPreference,
    };
  }

  const normalizedCategory = (category || sizeChart.category || "tshirt").toLowerCase();
  const weights = CATEGORY_WEIGHTS[normalizedCategory] || CATEGORY_WEIGHTS.tshirt;
  const fitOffset = FIT_OFFSET_CM[fitPreference] ?? 0;

  const clean = {
    chest: sanitizeNumber(measurements.chest),
    waist: sanitizeNumber(measurements.waist),
    hip: sanitizeNumber(measurements.hip),
    shoulder: sanitizeNumber(measurements.shoulder),
    height: sanitizeNumber(measurements.height),
  };

  // Determine which required measurements are present
  const expectedKeys = Object.keys(weights);
  const availableKeys = expectedKeys.filter((key) => clean[key] !== null);
  const missingKeys = expectedKeys.filter((key) => clean[key] === null);

  if (availableKeys.length === 0) {
    return {
      recommendedSize: null,
      confidence: 0,
      uncertainty: "high",
      incomplete: true,
      missingMeasurements: missingKeys,
      reasons: [
        `No valid measurements available for ${normalizedCategory}. Provide or calibrate at least one of: ${expectedKeys.join(", ")}.`,
      ],
      alternatives: [],
      fitPreference,
    };
  }

  const sizeEntries = Object.entries(sizeChart.sizes).sort(([a], [b]) => {
    const ia = SIZE_ORDER.indexOf(a.toUpperCase());
    const ib = SIZE_ORDER.indexOf(b.toUpperCase());
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  const scored = sizeEntries.map(([sizeLabel, ranges]) => {
    let totalWeight = 0;
    let totalPenalty = 0;
    const details = [];

    for (const key of availableKeys) {
      const range = ranges[key];
      if (!range) continue;
      // Fit preference shifts target measurement smoothly (positive = looser)
      const adjustedValue = clean[key] + fitOffset;
      const result = scoreMeasurementAgainstRange(adjustedValue, range);
      if (!result) continue;

      const weight = weights[key] || 0.2;
      totalWeight += weight;
      totalPenalty += result.penalty * weight;
      details.push({
        metric: key,
        valueCm: clean[key],
        rangeCm: range,
        status: result.status,
        diffCm: result.diffCm,
        source: measurementSources[key] || "estimated",
      });
    }

    const avgPenalty = totalWeight > 0 ? totalPenalty / totalWeight : 99;
    return {
      size: sizeLabel,
      penalty: Number(avgPenalty.toFixed(3)),
      fitScore: Math.max(0, Math.min(100, Math.round(100 - avgPenalty * 28))),
      details,
    };
  });

  scored.sort((a, b) => a.penalty - b.penalty);
  const best = scored[0];
  const runnerUp = scored[1] || null;

  // Confidence calculation accounting for completeness + user-provided vs estimated + margin
  const coverageRatio = availableKeys.length / expectedKeys.length;
  const userProvidedCount = availableKeys.filter(
    (k) => measurementSources[k] === "user"
  ).length;
  const sourceBoost = (userProvidedCount / availableKeys.length) * 0.16;
  const marginBonus = runnerUp
    ? Math.min(0.12, Math.max(0, (runnerUp.penalty - best.penalty) * 0.25))
    : 0.08;
  const fitPenalty = best.penalty > 0.8 ? 0.18 : 0;

  const rawConfidence = 0.42 + coverageRatio * 0.36 + sourceBoost + marginBonus - fitPenalty;
  const confidence = Math.max(0.2, Math.min(0.96, Number(rawConfidence.toFixed(2))));

  const uncertainty =
    missingKeys.length >= 2 || confidence < 0.55
      ? "high"
      : missingKeys.length === 1 || confidence < 0.78
      ? "moderate"
      : "low";

  const reasons = [];
  best.details.forEach((d) => {
    const srcLabel = d.source === "user" ? "your entered" : "estimated";
    if (d.status === "in-range") {
      reasons.push(
        `${capitalize(d.metric)} (${d.valueCm} cm, ${srcLabel}) fits within ${best.size} range (${d.rangeCm[0]}-${d.rangeCm[1]} cm).`
      );
    } else if (d.status === "tight") {
      reasons.push(
        `${capitalize(d.metric)} (${d.valueCm} cm, ${srcLabel}) is ${Math.abs(d.diffCm)} cm above ${best.size} max (${d.rangeCm[1]} cm) — may feel snug.`
      );
    } else {
      reasons.push(
        `${capitalize(d.metric)} (${d.valueCm} cm, ${srcLabel}) is ${Math.abs(d.diffCm)} cm below ${best.size} min (${d.rangeCm[0]} cm) — slightly relaxed.`
      );
    }
  });

  if (fitPreference !== "regular") {
    reasons.push(`Adjusted for your "${fitPreference}" fit preference.`);
  }

  if (missingKeys.length > 0) {
    reasons.push(
      `Incomplete measurement set: missing ${missingKeys.join(", ")}. Add manual measurements for higher accuracy.`
    );
  }

  if (runnerUp && runnerUp.penalty - best.penalty < 0.25) {
    reasons.push(
      `Close call between ${best.size} and ${runnerUp.size}; consider ${runnerUp.size} depending on how snug you like the fit.`
    );
  }

  return {
    recommendedSize: best.size,
    fitScore: best.fitScore,
    confidence,
    uncertainty,
    incomplete: missingKeys.length > 0,
    missingMeasurements: missingKeys,
    brand: sizeChart.brand,
    chartId: sizeChart.id,
    chartName: sizeChart.name,
    category: normalizedCategory,
    fitPreference,
    reasons,
    details: best.details,
    alternatives: scored.slice(1, 3).map((item) => ({
      size: item.size,
      fitScore: item.fitScore,
    })),
  };
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

module.exports = {
  recommendSize,
  SIZE_ORDER,
};
