import { useState } from "react";

const FIT_OPTIONS = [
  { id: "slim", label: "Slim" },
  { id: "regular", label: "Regular" },
  { id: "relaxed", label: "Relaxed" },
  { id: "oversized", label: "Oversized" },
];

const METRIC_LABELS = {
  height: "Height",
  shoulder: "Shoulder width",
  chest: "Chest circ.",
  waist: "Waist circ.",
  hip: "Hip circ.",
  armLength: "Arm length",
  legLength: "Leg length",
};

export default function MeasurementsSizePanel({
  referenceHeightCm,
  onChangeReferenceHeight,
  estimatedMeasurements,
  manualMeasurements,
  onChangeManualMeasurement,
  onClearManualMeasurements,
  sizeCharts,
  activeChartId,
  onSelectChartId,
  fitPreference,
  onChangeFitPreference,
  sizeRecommendation,
  onSaveSizeChart,
}) {
  const [activeTab, setActiveTab] = useState("size");
  const [showChartEditor, setShowChartEditor] = useState(false);
  const [chartBrand, setChartBrand] = useState("");
  const [chartCategory, setChartCategory] = useState("tshirt");
  const [chartJson, setChartJson] = useState(
    JSON.stringify(
      {
        XS: { chest: [82, 87], waist: [67, 72], shoulder: [40, 42] },
        S: { chest: [88, 94], waist: [73, 79], shoulder: [42, 44] },
        M: { chest: [95, 102], waist: [80, 87], shoulder: [44, 46] },
        L: { chest: [103, 110], waist: [88, 95], shoulder: [46, 48] },
        XL: { chest: [111, 118], waist: [96, 103], shoulder: [48, 50] },
        XXL: { chest: [119, 127], waist: [104, 112], shoulder: [50, 52] },
      },
      null,
      2
    )
  );
  const [chartError, setChartError] = useState("");
  const [chartSavedMsg, setChartSavedMsg] = useState("");

  const handleSaveChart = async (e) => {
    e.preventDefault();
    setChartError("");
    setChartSavedMsg("");
    if (!chartBrand.trim()) {
      setChartError("Brand name is required.");
      return;
    }
    try {
      const parsedSizes = JSON.parse(chartJson);
      if (!parsedSizes || typeof parsedSizes !== "object" || Object.keys(parsedSizes).length === 0) {
        setChartError("Size chart JSON must include at least one size (e.g. S, M, L).");
        return;
      }
      await onSaveSizeChart({
        brand: chartBrand.trim(),
        category: chartCategory,
        name: `${chartBrand.trim()} — ${chartCategory}`,
        sizes: parsedSizes,
      });
      setChartSavedMsg("Size chart saved.");
      setShowChartEditor(false);
    } catch (err) {
      setChartError(err.message || "Invalid JSON format.");
    }
  };

  const metrics = estimatedMeasurements?.metrics || null;

  return (
    <aside className="fc-panel fc-data-panel" aria-label="Measurements and size recommendations">
      <div className="fc-tab-bar" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "measurements"}
          className={`fc-tab ${activeTab === "measurements" ? "is-active" : ""}`}
          onClick={() => setActiveTab("measurements")}
        >
          Body Measurements
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "size"}
          className={`fc-tab ${activeTab === "size" ? "is-active" : ""}`}
          onClick={() => setActiveTab("size")}
        >
          Size Engine
        </button>
      </div>

      {activeTab === "measurements" && (
        <div className="fc-panel-body">
          <div className="fc-field-row">
            <label htmlFor="fc-height-cal" className="fc-label">
              Calibration Height (cm)
            </label>
            <input
              id="fc-height-cal"
              type="number"
              min="110"
              max="230"
              placeholder="e.g. 172"
              value={referenceHeightCm}
              onChange={(e) => onChangeReferenceHeight(e.target.value)}
              className="fc-input"
            />
          </div>
          <p className="fc-muted-note">
            Required to convert camera landmarks into calibrated centimetre estimates.
          </p>

          {!estimatedMeasurements && (
            <div className="fc-empty-state">
              Start the camera or upload a full-body photo to detect body landmarks and proportions.
            </div>
          )}

          {estimatedMeasurements && (
            <>
              <div className="fc-status-row">
                <span
                  className={`fc-pill ${
                    estimatedMeasurements.calibrated ? "is-ok" : "is-warn"
                  }`}
                >
                  {estimatedMeasurements.calibrated ? "Calibrated (cm)" : "Uncalibrated"}
                </span>
                <span className="fc-pill">
                  Confidence: {estimatedMeasurements.overallConfidenceLabel} (
                  {Math.round(estimatedMeasurements.overallConfidence * 100)}%)
                </span>
              </div>

              {estimatedMeasurements.calibrated && metrics ? (
                <ul className="fc-metric-list">
                  {Object.entries(METRIC_LABELS).map(([key, label]) => {
                    const entry = metrics[key];
                    return (
                      <li key={key} className="fc-metric-item">
                        <div>
                          <span className="fc-metric-label">{label}</span>
                          <span className="fc-metric-note">
                            {entry ? entry.note : "Not visible in frame"}
                          </span>
                        </div>
                        <div className="fc-metric-val-col">
                          <span className="fc-metric-value">
                            {entry ? `${entry.valueCm} cm` : "—"}
                          </span>
                          {entry && (
                            <span
                              className={`fc-conf-tag conf-${entry.confidenceLabel}`}
                            >
                              {entry.confidenceLabel}
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="fc-raw-box">
                  <h4>Raw Proportions (Not centimetres)</h4>
                  <p>
                    Shoulder / Torso ratio:{" "}
                    <strong>{estimatedMeasurements.rawRatios?.shoulderToTorso ?? "—"}</strong>
                  </p>
                  <p>
                    Shoulder / Hip ratio:{" "}
                    <strong>{estimatedMeasurements.rawRatios?.shoulderToHip ?? "—"}</strong>
                  </p>
                  <p>
                    Normalized shoulder span:{" "}
                    <strong>{estimatedMeasurements.rawRatios?.normalizedShoulder ?? "—"}%</strong>
                  </p>
                </div>
              )}

              {estimatedMeasurements.detectedRegions && (
                <div className="fc-regions-grid">
                  {Object.entries(estimatedMeasurements.detectedRegions).map(([region, ok]) => (
                    <span
                      key={region}
                      className={`fc-region-chip ${ok ? "is-detected" : "is-missing"}`}
                    >
                      {ok ? "✓" : "○"} {region}
                    </span>
                  ))}
                </div>
              )}

              {estimatedMeasurements.warnings?.length > 0 && (
                <div className="fc-warning-box">
                  {estimatedMeasurements.warnings.map((w, idx) => (
                    <p key={idx}>• {w}</p>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === "size" && (
        <div className="fc-panel-body">
          <div className="fc-size-hero">
            <div className="fc-size-label">Recommended Size</div>
            <div className="fc-size-value">
              {sizeRecommendation?.recommendedSize || "—"}
            </div>
            {sizeRecommendation?.recommendedSize ? (
              <div className="fc-size-meta">
                <span>Fit score: {sizeRecommendation.fitScore}%</span>
                <span className={`fc-conf-tag conf-${sizeRecommendation.uncertainty === "low" ? "high" : sizeRecommendation.uncertainty === "moderate" ? "moderate" : "low"}`}>
                  {sizeRecommendation.uncertainty} uncertainty (
                  {Math.round(sizeRecommendation.confidence * 100)}%)
                </span>
              </div>
            ) : (
              <div className="fc-muted-note">
                Calibrate height or enter measurements below.
              </div>
            )}
            {sizeRecommendation?.alternatives?.length > 0 && (
              <div className="fc-alt-sizes">
                Alternatives:{" "}
                {sizeRecommendation.alternatives
                  .map((a) => `${a.size} (${a.fitScore}%)`)
                  .join(" · ")}
              </div>
            )}
          </div>

          {sizeRecommendation?.reasons?.length > 0 && (
            <div className="fc-reasons-box">
              <h4>Why this size?</h4>
              <ul>
                {sizeRecommendation.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="fc-field-group">
            <label htmlFor="fc-chart-select" className="fc-label">
              Brand / Product Size Chart
            </label>
            <select
              id="fc-chart-select"
              className="fc-select"
              value={activeChartId}
              onChange={(e) => onSelectChartId(e.target.value)}
            >
              {sizeCharts.map((chart) => (
                <option key={chart.id} value={chart.id}>
                  {chart.name} ({chart.brand})
                </option>
              ))}
            </select>
          </div>

          <div className="fc-field-group">
            <span className="fc-label">Fit Preference</span>
            <div className="fc-fit-grid">
              {FIT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`fc-chip ${fitPreference === opt.id ? "is-active" : ""}`}
                  onClick={() => onChangeFitPreference(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="fc-field-group">
            <div className="fc-inline-header">
              <span className="fc-label">Manual Overrides (cm)</span>
              <button
                type="button"
                className="fc-link-btn"
                onClick={onClearManualMeasurements}
              >
                Reset
              </button>
            </div>
            <div className="fc-manual-grid">
              {["chest", "waist", "hip", "shoulder"].map((metric) => {
                const autoVal = metrics?.[metric]?.valueCm ?? "";
                return (
                  <label key={metric} className="fc-manual-field">
                    <span>{metric}</span>
                    <input
                      type="number"
                      min="30"
                      max="200"
                      step="0.5"
                      placeholder={autoVal ? `~${autoVal}` : "cm"}
                      value={manualMeasurements[metric] || ""}
                      onChange={(e) =>
                        onChangeManualMeasurement(metric, e.target.value)
                      }
                      className="fc-input"
                    />
                  </label>
                );
              })}
            </div>
          </div>

          <div className="fc-chart-editor-toggle">
            <button
              type="button"
              className="fc-btn fc-btn-secondary fc-btn-sm"
              onClick={() => setShowChartEditor((v) => !v)}
            >
              {showChartEditor ? "Hide Chart Editor" : "+ Add / Update Size Chart"}
            </button>
            {chartSavedMsg && <span className="fc-ok-text">{chartSavedMsg}</span>}
          </div>

          {showChartEditor && (
            <form className="fc-chart-form" onSubmit={handleSaveChart}>
              <input
                type="text"
                placeholder="Brand name (e.g. Myntra Roadster)"
                value={chartBrand}
                onChange={(e) => setChartBrand(e.target.value)}
                className="fc-input"
              />
              <select
                value={chartCategory}
                onChange={(e) => setChartCategory(e.target.value)}
                className="fc-select"
              >
                <option value="tshirt">T-Shirt</option>
                <option value="shirt">Shirt</option>
                <option value="dress">Dress</option>
                <option value="pants">Pants</option>
                <option value="jacket">Jacket</option>
              </select>
              <textarea
                rows={7}
                value={chartJson}
                onChange={(e) => setChartJson(e.target.value)}
                className="fc-textarea"
                aria-label="Size chart JSON"
              />
              {chartError && <p className="fc-error-text">{chartError}</p>}
              <button type="submit" className="fc-btn fc-btn-primary fc-btn-sm">
                Save Size Chart
              </button>
            </form>
          )}
        </div>
      )}
    </aside>
  );
}
