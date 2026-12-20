import { useRef } from "react";

const VIEWS = [
  { id: "front", label: "Front" },
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
  { id: "back", label: "Back" },
];

export default function FittingRoomViewport({
  inputMode,
  onChangeInputMode,
  cameraOn,
  cameraLoading,
  cameraError,
  facingMode,
  canSwitchCamera,
  onStartCamera,
  onStopCamera,
  onSwitchCamera,
  uploadedPhotoUrl,
  onUploadPhoto,
  onClearPhoto,
  onPhotoLoad,
  videoRef,
  photoImgRef,
  canvasRef,
  bodyDetected,
  modelStatus,
  activeView,
  autoFollowView,
  onSelectView,
  onToggleAutoFollow,
  detectedOrientation,
  hasCurrentViewAsset,
  showSkeleton,
  onToggleSkeleton,
  fitScale,
  onChangeFitScale,
  garmentOpacity,
  onChangeGarmentOpacity,
  onCaptureSnapshot,
  tryOnStatus,
  privacyConsent,
  onChangePrivacyConsent,
  aiTryOnLoading,
  aiTryOnError,
  aiTryOnResultUrl,
  onRunAiTryOn,
  onClearAiResult,
}) {
  const photoInputRef = useRef(null);

  const handlePhotoChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) return;
    onUploadPhoto(file);
    event.target.value = "";
  };

  const hasVisualSource = inputMode === "camera" ? cameraOn : Boolean(uploadedPhotoUrl);

  return (
    <section className="fc-viewport-col" aria-label="Virtual fitting room stage">
      {/* Mode & view toolbar */}
      <div className="fc-stage-toolbar">
        <div className="fc-segmented">
          <button
            type="button"
            className={inputMode === "camera" ? "is-active" : ""}
            onClick={() => onChangeInputMode("camera")}
          >
            Live Camera
          </button>
          <button
            type="button"
            className={inputMode === "photo" ? "is-active" : ""}
            onClick={() => onChangeInputMode("photo")}
          >
            Upload Photo
          </button>
        </div>

        <div className="fc-view-switcher" role="group" aria-label="View angle controls">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              className={`fc-view-btn ${activeView === v.id ? "is-active" : ""}`}
              onClick={() => onSelectView(v.id)}
            >
              {v.label}
            </button>
          ))}
        </div>

        <label className="fc-toggle-inline">
          <input
            type="checkbox"
            checked={autoFollowView}
            onChange={(e) => onToggleAutoFollow(e.target.checked)}
          />
          <span>Auto view</span>
        </label>
      </div>

      {/* Main fitting room canvas */}
      <div className="fc-stage-frame">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`fc-stage-video ${facingMode === "user" ? "is-mirrored" : ""}`}
          style={{ display: inputMode === "camera" && cameraOn ? "block" : "none" }}
        />

        {inputMode === "photo" && uploadedPhotoUrl && (
          <img
            ref={photoImgRef}
            src={uploadedPhotoUrl}
            alt="Uploaded full-body reference"
            className="fc-stage-photo"
            onLoad={onPhotoLoad}
          />
        )}

        <canvas
          ref={canvasRef}
          className="fc-stage-canvas"
          style={{ display: hasVisualSource && !aiTryOnResultUrl ? "block" : "none" }}
        />

        {aiTryOnResultUrl && (
          <div className="fc-ai-result-layer">
            <img src={aiTryOnResultUrl} alt="AI virtual try-on result" />
            <button
              type="button"
              className="fc-btn fc-btn-secondary fc-btn-sm fc-ai-close"
              onClick={onClearAiResult}
            >
              Back to Live Preview
            </button>
          </div>
        )}

        {/* Empty / onboarding placeholder */}
        {!hasVisualSource && (
          <div className="fc-stage-empty">
            <div className="fc-empty-badge">Real-Time Local Fitting Room</div>
            <h2>
              {inputMode === "camera"
                ? "Start your camera to preview garments"
                : "Upload a full-body photo"}
            </h2>
            <p>
              {inputMode === "camera"
                ? "Video stays on your device. MediaPipe tracks your body pose locally to drape and align clothing."
                : "Choose a well-lit, front-facing full-body photo for best landmark detection and measurements."}
            </p>
            <div className="fc-empty-actions">
              {inputMode === "camera" ? (
                <button
                  type="button"
                  className="fc-btn fc-btn-primary"
                  onClick={onStartCamera}
                  disabled={cameraLoading}
                >
                  {cameraLoading ? "Starting Camera & Models..." : "Start Camera"}
                </button>
              ) : (
                <button
                  type="button"
                  className="fc-btn fc-btn-primary"
                  onClick={() => photoInputRef.current?.click()}
                >
                  Choose Full-Body Photo
                </button>
              )}
            </div>
          </div>
        )}

        {/* Floating status indicators */}
        {hasVisualSource && (
          <div className="fc-stage-hud">
            <span className={`fc-pill ${bodyDetected ? "is-ok" : "is-warn"}`}>
              {bodyDetected ? "Body tracked" : "Looking for body..."}
            </span>
            {detectedOrientation && bodyDetected && (
              <span className="fc-pill">
                Pose: {detectedOrientation.label} ({Math.round(detectedOrientation.yawDeg)}°)
              </span>
            )}
            <span className="fc-pill fc-pill-subtle">Preview: Mesh + Pose</span>
          </div>
        )}

        {/* Loading overlay */}
        {(cameraLoading || aiTryOnLoading) && (
          <div className="fc-loading-overlay">
            <div className="fc-spinner" />
            <span>
              {aiTryOnLoading
                ? "Generating AI try-on via self-hosted GPU server..."
                : "Loading MediaPipe vision models..."}
            </span>
          </div>
        )}

        {/* Single-view transparency banner */}
        {!hasCurrentViewAsset && (
          <div className="fc-view-warning">
            This garment only provides a front image — {activeView} view uses
            perspective foreshortening only. Supply multi-view images for true 360° try-on.
          </div>
        )}

        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          onChange={handlePhotoChange}
          hidden
        />
      </div>

      {/* Errors */}
      {cameraError && (
        <div className="fc-alert fc-alert-error" role="alert">
          {cameraError}
        </div>
      )}
      {aiTryOnError && (
        <div className="fc-alert fc-alert-error" role="alert">
          {aiTryOnError}
        </div>
      )}

      {/* Stage controls bar */}
      <div className="fc-controls-bar">
        <div className="fc-controls-group">
          {inputMode === "camera" ? (
            <>
              <button
                type="button"
                className={`fc-btn ${cameraOn ? "fc-btn-danger" : "fc-btn-primary"}`}
                onClick={cameraOn ? onStopCamera : onStartCamera}
                disabled={cameraLoading}
              >
                {cameraOn ? "Stop Camera" : "Start Camera"}
              </button>
              {canSwitchCamera && (
                <button
                  type="button"
                  className="fc-btn fc-btn-secondary"
                  onClick={onSwitchCamera}
                  disabled={cameraLoading}
                >
                  Switch ({facingMode === "user" ? "Front" : "Rear"})
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="fc-btn fc-btn-primary"
                onClick={() => photoInputRef.current?.click()}
              >
                {uploadedPhotoUrl ? "Change Photo" : "Upload Photo"}
              </button>
              {uploadedPhotoUrl && (
                <button
                  type="button"
                  className="fc-btn fc-btn-secondary"
                  onClick={onClearPhoto}
                >
                  Remove Photo
                </button>
              )}
            </>
          )}

          {hasVisualSource && (
            <button
              type="button"
              className="fc-btn fc-btn-secondary"
              onClick={onCaptureSnapshot}
            >
              Capture Snapshot
            </button>
          )}
        </div>

        <div className="fc-controls-sliders">
          <label className="fc-slider-label">
            <span>Scale</span>
            <input
              type="range"
              min="0.82"
              max="1.28"
              step="0.02"
              value={fitScale}
              onChange={(e) => onChangeFitScale(Number(e.target.value))}
            />
          </label>
          <label className="fc-slider-label">
            <span>Opacity</span>
            <input
              type="range"
              min="0.5"
              max="1"
              step="0.02"
              value={garmentOpacity}
              onChange={(e) => onChangeGarmentOpacity(Number(e.target.value))}
            />
          </label>
          <label className="fc-toggle-inline">
            <input
              type="checkbox"
              checked={showSkeleton}
              onChange={(e) => onToggleSkeleton(e.target.checked)}
            />
            <span>Skeleton</span>
          </label>
        </div>
      </div>

      {/* Honest AI VTON status & opt-in privacy consent drawer */}
      <div className="fc-vton-footer">
        <div className="fc-vton-info">
          <strong>AI Diffusion Try-On:</strong>{" "}
          {tryOnStatus?.diffusionAvailable ? (
            <span className="fc-ok-text">
              Connected ({tryOnStatus.activeProvider})
            </span>
          ) : (
            <span className="fc-muted-text">
              Local real-time preview active (no GPU diffusion server connected; paid APIs disabled).
            </span>
          )}
          <span className="fc-model-tag">{modelStatus}</span>
        </div>

        <div className="fc-vton-actions">
          <label className="fc-consent-check">
            <input
              type="checkbox"
              checked={privacyConsent}
              onChange={(e) => onChangePrivacyConsent(e.target.checked)}
            />
            <span>I consent to sending this frame to the configured VTON server</span>
          </label>
          <button
            type="button"
            className="fc-btn fc-btn-secondary fc-btn-sm"
            onClick={onRunAiTryOn}
            disabled={
              aiTryOnLoading ||
              !hasVisualSource ||
              !privacyConsent ||
              !tryOnStatus?.diffusionAvailable
            }
            title={
              !tryOnStatus?.diffusionAvailable
                ? "Configure a self-hosted FASHN VTON v1.5 or Leffa GPU server via VTON_PROVIDER_URL"
                : !privacyConsent
                ? "Check privacy consent first"
                : "Run diffusion virtual try-on"
            }
          >
            Run AI Try-On
          </button>
        </div>
      </div>
    </section>
  );
}
