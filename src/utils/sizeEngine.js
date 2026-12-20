/**
 * FitCheck AI — Client-side Size Recommendation Engine
 * Used for instant offline recommendations and seamlessly aligned with
 * src/server/utils/sizeEngine.js.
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

function sanitize(value) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function scoreRange(value, range) {
  if (!Array.isArray(range) || range.length !== 2) return null;
  const [min, max] = range;
  const mid = (min + max) / 2;
  const halfSpan = Math.max(0.5, (max - min) / 2);

  if (value >= min && value <= max) {
    return {
      penalty: (Math.abs(value - mid) / halfSpan) * 0.25,
      status: "in-range",
      diffCm: 0,
    };
  }
  if (value < min) {
    const under = min - value;
    return { penalty: 0.5 + under / 3.0, status: "loose", diffCm: -Number(under.toFixed(1)) };
  }
  const over = value - max;
  return { penalty: 0.65 + over / 2.4, status: "tight", diffCm: Number(over.toFixed(1)) };
}

export function computeSizeRecommendation({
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
      reasons: ["No size chart selected for this product."],
      alternatives: [],
      fitPreference,
    };
  }

  const normalizedCategory = (category || sizeChart.category || "tshirt").toLowerCase();
  const weights = CATEGORY_WEIGHTS[normalizedCategory] || CATEGORY_WEIGHTS.tshirt;
  const fitOffset = FIT_OFFSET_CM[fitPreference] ?? 0;

  const clean = {
    chest: sanitize(measurements.chest),
    waist: sanitize(measurements.waist),
    hip: sanitize(measurements.hip),
    shoulder: sanitize(measurements.shoulder),
    height: sanitize(measurements.height),
  };

  const expectedKeys = Object.keys(weights);
  const availableKeys = expectedKeys.filter((k) => clean[k] !== null);
  const missingKeys = expectedKeys.filter((k) => clean[k] === null);

  if (availableKeys.length === 0) {
    return {
      recommendedSize: null,
      confidence: 0,
      uncertainty: "high",
      incomplete: true,
      missingMeasurements: missingKeys,
      brand: sizeChart.brand,
      chartName: sizeChart.name,
      reasons: [
        `Enter your height to calibrate camera measurements, or type manual values for: ${expectedKeys.join(", ")}.`,
      ],
      alternatives: [],
      fitPreference,
    };
  }

  const entries = Object.entries(sizeChart.sizes).sort(([a], [b]) => {
    const ia = SIZE_ORDER.indexOf(a.toUpperCase());
    const ib = SIZE_ORDER.indexOf(b.toUpperCase());
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  const scored = entries.map(([label, ranges]) => {
    let totalWeight = 0;
    let totalPenalty = 0;
    const details = [];

    for (const key of availableKeys) {
      const range = ranges[key];
      if (!range) continue;
      const result = scoreRange(clean[key] + fitOffset, range);
      if (!result) continue;
      const w = weights[key] || 0.2;
      totalWeight += w;
      totalPenalty += result.penalty * w;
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
      size: label,
      penalty: Number(avgPenalty.toFixed(3)),
      fitScore: Math.max(0, Math.min(100, Math.round(100 - avgPenalty * 28))),
      details,
    };
  });

  scored.sort((a, b) => a.penalty - b.penalty);
  const best = scored[0];
  const runnerUp = scored[1] || null;

  const coverageRatio = availableKeys.length / expectedKeys.length;
  const userCount = availableKeys.filter((k) => measurementSources[k] === "user").length;
  const sourceBoost = (userCount / availableKeys.length) * 0.16;
  const marginBonus = runnerUp
    ? Math.min(0.12, Math.max(0, (runnerUp.penalty - best.penalty) * 0.25))
    : 0.08;
  const fitPenalty = best.penalty > 0.8 ? 0.18 : 0;

  const confidence = Math.max(
    0.2,
    Math.min(0.96, Number((0.42 + coverageRatio * 0.36 + sourceBoost + marginBonus - fitPenalty).toFixed(2)))
  );

  const uncertainty =
    missingKeys.length >= 2 || confidence < 0.55
      ? "high"
      : missingKeys.length === 1 || confidence < 0.78
      ? "moderate"
      : "low";

  const reasons = best.details.map((d) => {
    const src = d.source === "user" ? "your entered" : "estimated";
    if (d.status === "in-range") {
      return `${capitalize(d.metric)} (${d.valueCm} cm, ${src}) falls inside ${best.size} (${d.rangeCm[0]}–${d.rangeCm[1]} cm).`;
    }
    if (d.status === "tight") {
      return `${capitalize(d.metric)} (${d.valueCm} cm, ${src}) is ${Math.abs(d.diffCm)} cm over ${best.size} max (${d.rangeCm[1]} cm).`;
    }
    return `${capitalize(d.metric)} (${d.valueCm} cm, ${src}) is ${Math.abs(d.diffCm)} cm below ${best.size} min (${d.rangeCm[0]} cm).`;
  });

  if (fitPreference !== "regular") {
    reasons.push(`Adjusted for "${fitPreference}" fit preference.`);
  }
  if (missingKeys.length > 0) {
    reasons.push(`Missing ${missingKeys.join(", ")} — add manual measurements for higher certainty.`);
  }
  if (runnerUp && runnerUp.penalty - best.penalty < 0.25) {
    reasons.push(`Close match between ${best.size} and ${runnerUp.size}.`);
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
