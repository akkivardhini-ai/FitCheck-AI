import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_CATALOG,
  DEFAULT_SIZE_CHARTS,
  mergeCatalogWithBundledAssets,
} from "../data/catalog";
import {
  getImageSegmenter,
  getPoseLandmarker,
} from "../cv/visionModels";
import { estimateOrientation, smoothValue } from "../cv/orientation";
import { estimateBodyMeasurements } from "../cv/measurements";
import {
  createCoordinateProjector,
  drawPoseSkeleton,
  drawWarpedGarment,
  prepareGarmentCanvas,
} from "../cv/garmentRenderer";
import { computeSizeRecommendation } from "../utils/sizeEngine";
import {
  DEFAULT_BACKEND_URL,
  emitWidgetEvent,
  registerGlobalSDK,
} from "../sdk/widgetContract";
import ClothingPanel from "../components/ClothingPanel";
import FittingRoomViewport from "../components/FittingRoomViewport";
import MeasurementsSizePanel from "../components/MeasurementsSizePanel";

function friendlyCameraError(error) {
  if (!error) return "Unable to start camera.";
  const name = error.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied. Allow camera access in your browser site settings, or switch to Upload Photo mode.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera device was detected on this system. Connect a webcam or use Upload Photo mode.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Camera is already in use by another app. Close other video apps and try again.";
  }
  if (name === "SecurityError") {
    return "Camera requires a secure context (https:// or http://localhost).";
  }
  return error.message || "Camera or pose model initialization failed.";
}

export default function FitCheckWidget({
  initialProductId = null,
  initialProductImage = null,
  initialProductName = null,
  initialBrand = null,
  initialCategory = null,
  initialSizeChart = null,
  backendUrl = DEFAULT_BACKEND_URL,
  onTryOnResult,
  onSizeRecommendation,
}) {
  // Backend & SDK state
  const [backendStatus, setBackendStatus] = useState("checking");
  const [tryOnStatus, setTryOnStatus] = useState({
    diffusionAvailable: false,
    activeProvider: "browser-realtime-preview",
  });
  const [modelStatus, setModelStatus] = useState("Models load on demand");

  // Catalog & garment selection
  const [products, setProducts] = useState(DEFAULT_CATALOG);
  const [selectedProduct, setSelectedProduct] = useState(() => {
    if (initialProductImage) {
      return {
        id: initialProductId || "SDK-EXT-001",
        name: initialProductName || "Storefront Product",
        brand: initialBrand || "Partner Brand",
        category: initialCategory || "tshirt",
        image: initialProductImage,
        views: { front: initialProductImage },
        chartId: initialSizeChart?.id || "fitcheck-basics-tops",
      };
    }
    if (initialProductId) {
      const match = DEFAULT_CATALOG.find((p) => p.id === initialProductId);
      if (match) return match;
    }
    return DEFAULT_CATALOG[0];
  });

  // Size charts & recommendations
  const [sizeCharts, setSizeCharts] = useState(() =>
    initialSizeChart ? [initialSizeChart, ...DEFAULT_SIZE_CHARTS] : DEFAULT_SIZE_CHARTS
  );
  const [activeChartId, setActiveChartId] = useState(
    initialSizeChart?.id || selectedProduct?.chartId || DEFAULT_SIZE_CHARTS[0].id
  );
  const [fitPreference, setFitPreference] = useState("regular");
  const [referenceHeightCm, setReferenceHeightCm] = useState("172");
  const [manualMeasurements, setManualMeasurements] = useState({});

  // Input mode & camera
  const [inputMode, setInputMode] = useState("camera");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [facingMode, setFacingMode] = useState("user");
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);

  // Uploaded photo & object URL tracking for cleanup
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState(null);
  const uploadedUrlsRef = useRef([]);

  // Pose tracking & rendering options
  const [bodyDetected, setBodyDetected] = useState(false);
  const [detectedOrientation, setDetectedOrientation] = useState(null);
  const [estimatedMeasurements, setEstimatedMeasurements] = useState(null);
  const [activeView, setActiveView] = useState("front");
  const [autoFollowView, setAutoFollowView] = useState(true);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [fitScale, setFitScale] = useState(1.0);
  const [garmentOpacity, setGarmentOpacity] = useState(0.95);

  // Optional self-hosted AI VTON state
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [aiTryOnLoading, setAiTryOnLoading] = useState(false);
  const [aiTryOnError, setAiTryOnError] = useState("");
  const [aiTryOnResultUrl, setAiTryOnResultUrl] = useState(null);

  // Refs
  const videoRef = useRef(null);
  const photoImgRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const poseVideoRef = useRef(null);
  const poseImageRef = useRef(null);
  const segImageRef = useRef(null);
  const preparedGarmentRef = useRef(null);
  const [garmentReadyVersion, setGarmentReadyVersion] = useState(0);
  const lastSizeSignatureRef = useRef("");
  const smoothedYawRef = useRef(0);
  const lastUiUpdateRef = useRef(0);

  // Keep latest settings accessible inside requestAnimationFrame without restarting camera
  const settingsRef = useRef({});
  useEffect(() => {
    settingsRef.current = {
      selectedProduct,
      activeView,
      autoFollowView,
      showSkeleton,
      fitScale,
      garmentOpacity,
      referenceHeightCm,
    };
  });

  const trackObjectUrl = useCallback((url) => {
    uploadedUrlsRef.current.push(url);
    return url;
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOn(false);
    setBodyDetected(false);
  }, []);

  // Cleanup camera stream and temporary object URLs on unmount
  useEffect(() => {
    return () => {
      stopCamera();
      uploadedUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      uploadedUrlsRef.current = [];
    };
  }, [stopCamera]);

  // Probe camera device count (best-effort)
  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => {
        const videoInputs = devices.filter((d) => d.kind === "videoinput");
        setCanSwitchCamera(videoInputs.length > 1);
      })
      .catch(() => {});
  }, [cameraOn]);

  // Sync catalog, size charts, and VTON status from Express backend
  useEffect(() => {
    let active = true;

    fetch(`${backendUrl}/api/health`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("unhealthy"))))
      .then((data) => {
        if (!active) return;
        setBackendStatus("connected");
        if (data?.tryOn) setTryOnStatus(data.tryOn);
      })
      .catch(() => {
        if (!active) return;
        setBackendStatus("offline");
      });

    fetch(`${backendUrl}/api/catalog`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.products) return;
        const merged = mergeCatalogWithBundledAssets(data.products);
        setProducts(merged);
      })
      .catch(() => {});

    fetch(`${backendUrl}/api/size-charts`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.sizeCharts?.length) return;
        setSizeCharts((prev) => {
          const map = new Map(prev.map((c) => [c.id, c]));
          data.sizeCharts.forEach((c) => map.set(c.id, c));
          return Array.from(map.values());
        });
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [backendUrl]);

  // Register global embeddable SDK + iframe postMessage bridge
  useEffect(() => {
    return registerGlobalSDK({
      onInit: (cfg) => {
        if (cfg.sizeChart?.id) {
          setSizeCharts((prev) => [
            cfg.sizeChart,
            ...prev.filter((c) => c.id !== cfg.sizeChart.id),
          ]);
          setActiveChartId(cfg.sizeChart.id);
        }
        if (cfg.productImage) {
          const extProduct = {
            id: cfg.productId || `SDK-${Date.now().toString(36)}`,
            name: cfg.productName || "Partner Garment",
            brand: cfg.brand || "Partner Store",
            category: cfg.category || "tshirt",
            image: cfg.productImage,
            views: cfg.productViews || { front: cfg.productImage },
            chartId: cfg.sizeChart?.id || activeChartId,
          };
          setProducts((prev) => [
            extProduct,
            ...prev.filter((p) => p.id !== extProduct.id),
          ]);
          setSelectedProduct(extProduct);
          setAiTryOnResultUrl(null);
        }
      },
      onSnapshot: () => canvasRef.current?.toDataURL("image/png") || null,
    });
  }, [activeChartId]);

  // Load & prepare active garment view image (background keying + tight bbox)
  const currentGarmentSrc = useMemo(() => {
    if (!selectedProduct) return null;
    return selectedProduct.views?.[activeView] || selectedProduct.views?.front || selectedProduct.image;
  }, [selectedProduct, activeView]);

  const hasCurrentViewAsset = Boolean(
    selectedProduct?.views?.[activeView] || activeView === "front"
  );

  useEffect(() => {
    if (!currentGarmentSrc) {
      preparedGarmentRef.current = null;
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      preparedGarmentRef.current = prepareGarmentCanvas(img, currentGarmentSrc);
      setGarmentReadyVersion((v) => v + 1);
    };
    img.onerror = () => {
      if (!cancelled) {
        preparedGarmentRef.current = null;
        setGarmentReadyVersion((v) => v + 1);
      }
    };
    img.src = currentGarmentSrc;
    return () => {
      cancelled = true;
    };
  }, [currentGarmentSrc]);

  // Start camera first for fast permission/device feedback, then load MediaPipe model
  const startCamera = useCallback(
    async (requestedFacing = facingMode) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          "Your browser does not support camera access. Use Upload Photo mode instead."
        );
        return;
      }

      setCameraLoading(true);
      setCameraError("");
      setAiTryOnResultUrl(null);
      stopCamera();

      let acquiredStream = null;
      try {
        acquiredStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: requestedFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        streamRef.current = acquiredStream;
        if (videoRef.current) {
          videoRef.current.srcObject = acquiredStream;
          await videoRef.current.play();
        }
        setFacingMode(requestedFacing);
        setCameraOn(true);

        const poseWrapped = await getPoseLandmarker("VIDEO");
        poseVideoRef.current = poseWrapped.instance;
        setModelStatus(`${poseWrapped.modelName} (local)`);
      } catch (err) {
        if (acquiredStream && !poseVideoRef.current) {
          acquiredStream.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
          if (videoRef.current) {
            videoRef.current.srcObject = null;
          }
          setCameraOn(false);
        }
        setCameraError(friendlyCameraError(err));
      } finally {
        setCameraLoading(false);
      }
    },
    [facingMode, stopCamera]
  );

  const handleSwitchCamera = () => {
    const next = facingMode === "user" ? "environment" : "user";
    startCamera(next);
  };

  const handleChangeInputMode = (nextMode) => {
    if (nextMode === inputMode) return;
    setAiTryOnResultUrl(null);
    setCameraError("");
    if (nextMode === "photo") {
      stopCamera();
    }
    setInputMode(nextMode);
  };

  // Real-time VIDEO pose detection & mesh garment warping loop
  useEffect(() => {
    if (inputMode !== "camera" || !cameraOn) return;

    let rafId = 0;
    let lastVideoTime = -1;

    const loop = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const model = poseVideoRef.current;

      if (video && canvas && model && video.readyState >= 2 && video.videoWidth > 0) {
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(1, Math.round(rect.width));
        const targetH = Math.max(1, Math.round(rect.height));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        if (video.currentTime !== lastVideoTime) {
          lastVideoTime = video.currentTime;
          const now = performance.now();

          try {
            const results = model.detectForVideo(video, now);
            const ctx = canvas.getContext("2d");
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            const landmarks = results.landmarks?.[0] || null;
            const worldLandmarks = results.worldLandmarks?.[0] || null;
            const cfg = settingsRef.current;

            if (landmarks) {
              const orientation = estimateOrientation(landmarks, worldLandmarks);
              smoothedYawRef.current = smoothValue(smoothedYawRef.current, orientation.yawDeg, 0.25);
              const smoothedOrientation = {
                ...orientation,
                yawDeg: Number(smoothedYawRef.current.toFixed(1)),
              };

              const projector = createCoordinateProjector({
                sourceWidth: video.videoWidth,
                sourceHeight: video.videoHeight,
                canvasWidth: canvas.width,
                canvasHeight: canvas.height,
                fit: "cover",
                mirrored: facingMode === "user",
              });

              if (preparedGarmentRef.current) {
                const sharedSideAsset =
                  cfg.selectedProduct?.views?.left &&
                  cfg.selectedProduct?.views?.left === cfg.selectedProduct?.views?.right;
                drawWarpedGarment({
                  ctx,
                  preparedGarment: preparedGarmentRef.current,
                  landmarks,
                  projector,
                  category: cfg.selectedProduct?.category || "tshirt",
                  orientation: smoothedOrientation,
                  fitScale: cfg.fitScale,
                  opacity: cfg.garmentOpacity,
                  flipHorizontal: Boolean(sharedSideAsset && cfg.activeView === "left"),
                });
              }

              if (cfg.showSkeleton) {
                drawPoseSkeleton(ctx, landmarks, projector);
              }

              // Throttle React state updates to ~4 fps to keep video butter-smooth
              if (now - lastUiUpdateRef.current > 240) {
                lastUiUpdateRef.current = now;
                setBodyDetected(true);
                setDetectedOrientation(smoothedOrientation);
                if (cfg.autoFollowView && orientation.confidence >= 0.58) {
                  setActiveView(orientation.view);
                }
                const est = estimateBodyMeasurements(landmarks, worldLandmarks, {
                  referenceHeightCm: cfg.referenceHeightCm,
                  orientationView: orientation.view,
                });
                setEstimatedMeasurements(est);
              }
            } else if (now - lastUiUpdateRef.current > 260) {
              lastUiUpdateRef.current = now;
              setBodyDetected(false);
              setEstimatedMeasurements(null);
            }
          } catch (err) {
            console.error("Video detection frame error:", err);
          }
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    loop();
    return () => cancelAnimationFrame(rafId);
  }, [inputMode, cameraOn, facingMode]);

  // Single-photo IMAGE pose + optional segmentation processing
  const processStaticPhoto = useCallback(async () => {
    if (inputMode !== "photo" || !uploadedPhotoUrl) return;
    const imgEl = photoImgRef.current;
    const canvas = canvasRef.current;
    if (!imgEl || !canvas || !imgEl.complete || imgEl.naturalWidth === 0) return;

    try {
      setCameraLoading(true);
      setCameraError("");

      if (!poseImageRef.current) {
        const wrapped = await getPoseLandmarker("IMAGE");
        poseImageRef.current = wrapped.instance;
        setModelStatus(`${wrapped.modelName} (local)`);
      }
      if (!segImageRef.current) {
        const segWrapped = await getImageSegmenter("IMAGE");
        if (segWrapped) {
          segImageRef.current = segWrapped.instance;
          setModelStatus(`pose + ${segWrapped.modelName} (local)`);
        }
      }

      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(rect.width));
      canvas.height = Math.max(1, Math.round(rect.height));
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const results = poseImageRef.current.detect(imgEl);
      const landmarks = results.landmarks?.[0] || null;
      const worldLandmarks = results.worldLandmarks?.[0] || null;

      if (!landmarks) {
        setBodyDetected(false);
        setEstimatedMeasurements(null);
        setCameraError(
          "No body detected in the uploaded photo. Try a clearer, well-lit full-body photo facing the camera."
        );
        return;
      }

      const orientation = estimateOrientation(landmarks, worldLandmarks);
      setBodyDetected(true);
      setDetectedOrientation(orientation);
      if (autoFollowView && orientation.confidence >= 0.58) {
        setActiveView(orientation.view);
      }

      const est = estimateBodyMeasurements(landmarks, worldLandmarks, {
        referenceHeightCm,
        orientationView: orientation.view,
      });
      setEstimatedMeasurements(est);

      const projector = createCoordinateProjector({
        sourceWidth: imgEl.naturalWidth,
        sourceHeight: imgEl.naturalHeight,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        fit: "contain",
        mirrored: false,
      });

      if (preparedGarmentRef.current) {
        // Draw garment onto an offscreen canvas so we can clip gently with ImageSegmenter mask if loaded
        const gCanvas = document.createElement("canvas");
        gCanvas.width = canvas.width;
        gCanvas.height = canvas.height;
        const gCtx = gCanvas.getContext("2d");

        const sharedSideAsset =
          selectedProduct?.views?.left &&
          selectedProduct?.views?.left === selectedProduct?.views?.right;

        drawWarpedGarment({
          ctx: gCtx,
          preparedGarment: preparedGarmentRef.current,
          landmarks,
          projector,
          category: selectedProduct?.category || "tshirt",
          orientation,
          fitScale,
          opacity: garmentOpacity,
          flipHorizontal: Boolean(sharedSideAsset && activeView === "left"),
        });

        // Apply MediaPipe ImageSegmenter person silhouette mask gently when loaded
        if (segImageRef.current) {
          try {
            const segResult = segImageRef.current.segment(imgEl);
            const mask = segResult?.confidenceMasks?.[0];
            if (mask) {
              const maskW = mask.width;
              const maskH = mask.height;
              const conf = mask.getAsFloat32Array();
              const maskCanvas = document.createElement("canvas");
              maskCanvas.width = maskW;
              maskCanvas.height = maskH;
              const mCtx = maskCanvas.getContext("2d");
              const mImg = mCtx.createImageData(maskW, maskH);
              for (let i = 0; i < conf.length; i++) {
                // Soft alpha edge so garment borders never hard-clip unnaturally
                const v = conf[i];
                const alpha = v > 0.25 ? Math.min(255, Math.round(((v - 0.15) / 0.55) * 255)) : 0;
                const p = i * 4;
                mImg.data[p] = 255;
                mImg.data[p + 1] = 255;
                mImg.data[p + 2] = 255;
                mImg.data[p + 3] = alpha;
              }
              mCtx.putImageData(mImg, 0, 0);

              const clipCanvas = document.createElement("canvas");
              clipCanvas.width = canvas.width;
              clipCanvas.height = canvas.height;
              const cCtx = clipCanvas.getContext("2d");
              cCtx.drawImage(
                maskCanvas,
                projector.drawRect.x,
                projector.drawRect.y,
                projector.drawRect.w,
                projector.drawRect.h
              );

              gCtx.save();
              gCtx.globalCompositeOperation = "destination-in";
              gCtx.drawImage(clipCanvas, 0, 0);
              gCtx.restore();
            }
            segResult?.close?.();
          } catch {
            // Fall back cleanly to unmasked pose-warped garment
          }
        }

        ctx.drawImage(gCanvas, 0, 0);
      }

      if (showSkeleton) {
        drawPoseSkeleton(ctx, landmarks, projector);
      }
    } catch (err) {
      setCameraError(err.message || "Photo analysis failed.");
    } finally {
      setCameraLoading(false);
    }
  }, [
    inputMode,
    uploadedPhotoUrl,
    selectedProduct,
    activeView,
    referenceHeightCm,
    autoFollowView,
    showSkeleton,
    fitScale,
    garmentOpacity,
  ]);

  useEffect(() => {
    if (inputMode !== "photo" || !uploadedPhotoUrl) return;
    const rafId = requestAnimationFrame(() => {
      processStaticPhoto();
    });
    return () => cancelAnimationFrame(rafId);
  }, [inputMode, uploadedPhotoUrl, garmentReadyVersion, processStaticPhoto]);

  const handleUploadPhoto = (file) => {
    if (uploadedPhotoUrl) {
      URL.revokeObjectURL(uploadedPhotoUrl);
    }
    const url = trackObjectUrl(URL.createObjectURL(file));
    setUploadedPhotoUrl(url);
    setAiTryOnResultUrl(null);
    setCameraError("");
  };

  const handleClearPhoto = () => {
    if (uploadedPhotoUrl) {
      URL.revokeObjectURL(uploadedPhotoUrl);
    }
    setUploadedPhotoUrl(null);
    setBodyDetected(false);
    setEstimatedMeasurements(null);
    setAiTryOnResultUrl(null);
  };

  const handleSelectProduct = (item) => {
    setSelectedProduct(item);
    setAiTryOnResultUrl(null);
    if (item.chartId && sizeCharts.some((c) => c.id === item.chartId)) {
      setActiveChartId(item.chartId);
    }
  };

  const handleUploadGarment = (file, category) => {
    const url = trackObjectUrl(URL.createObjectURL(file));
    const customProduct = {
      id: `USER-${Date.now().toString(36).toUpperCase()}`,
      name: file.name.replace(/\.[^.]+$/, ""),
      brand: "Custom Upload",
      category,
      color: "Custom",
      fitType: "regular",
      image: url,
      views: { front: url },
      chartId:
        sizeCharts.find((c) => c.category === category)?.id || sizeCharts[0]?.id,
      description: "User-uploaded local garment image (front view only).",
    };
    setProducts((prev) => [customProduct, ...prev]);
    handleSelectProduct(customProduct);
    setActiveView("front");
  };

  // Combine user manual overrides with calibrated camera estimates
  const activeChart = useMemo(
    () =>
      sizeCharts.find((c) => c.id === activeChartId) ||
      sizeCharts.find((c) => c.category === selectedProduct?.category) ||
      sizeCharts[0] ||
      null,
    [sizeCharts, activeChartId, selectedProduct]
  );

  const sizeRecommendation = useMemo(() => {
    const merged = {};
    const sources = {};
    const autoMetrics = estimatedMeasurements?.metrics || {};

    ["chest", "waist", "hip", "shoulder", "height"].forEach((key) => {
      const manualVal = Number(manualMeasurements[key]);
      if (Number.isFinite(manualVal) && manualVal > 0) {
        merged[key] = manualVal;
        sources[key] = "user";
      } else if (autoMetrics[key]?.valueCm) {
        merged[key] = autoMetrics[key].valueCm;
        sources[key] = "estimated";
      }
    });

    return computeSizeRecommendation({
      measurements: merged,
      measurementSources: sources,
      sizeChart: activeChart,
      category: selectedProduct?.category || "tshirt",
      fitPreference,
    });
  }, [estimatedMeasurements, manualMeasurements, activeChart, selectedProduct, fitPreference]);

  useEffect(() => {
    if (!sizeRecommendation?.recommendedSize) return;
    const signature = [
      sizeRecommendation.recommendedSize,
      sizeRecommendation.fitScore,
      sizeRecommendation.confidence,
      sizeRecommendation.chartId,
      sizeRecommendation.fitPreference,
      sizeRecommendation.uncertainty,
    ].join("|");
    if (lastSizeSignatureRef.current === signature) return;
    lastSizeSignatureRef.current = signature;
    onSizeRecommendation?.(sizeRecommendation);
    emitWidgetEvent("size_result", sizeRecommendation);
  }, [sizeRecommendation, onSizeRecommendation]);

  const handleSaveSizeChart = async (newChartPayload) => {
    const fallbackChart = {
      ...newChartPayload,
      id: `${newChartPayload.brand.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`,
      unit: "cm",
    };

    try {
      const res = await fetch(`${backendUrl}/api/size-charts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newChartPayload),
      });
      if (res.ok) {
        const data = await res.json();
        const saved = data.sizeChart || fallbackChart;
        setSizeCharts((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)]);
        setActiveChartId(saved.id);
        return;
      }
    } catch {
      // Offline fallback — store in browser session state
    }

    setSizeCharts((prev) => [fallbackChart, ...prev]);
    setActiveChartId(fallbackChart.id);
  };

  const captureCompositeDataUrl = () => {
    const overlay = canvasRef.current;
    if (!overlay) return null;

    const out = document.createElement("canvas");
    out.width = overlay.width || 640;
    out.height = overlay.height || 480;
    const ctx = out.getContext("2d");

    if (inputMode === "camera" && videoRef.current?.readyState >= 2) {
      const v = videoRef.current;
      const proj = createCoordinateProjector({
        sourceWidth: v.videoWidth,
        sourceHeight: v.videoHeight,
        canvasWidth: out.width,
        canvasHeight: out.height,
        fit: "cover",
        mirrored: facingMode === "user",
      });
      ctx.save();
      if (facingMode === "user") {
        ctx.translate(out.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(v, proj.drawRect.x, proj.drawRect.y, proj.drawRect.w, proj.drawRect.h);
      ctx.restore();
    } else if (inputMode === "photo" && photoImgRef.current?.complete) {
      const img = photoImgRef.current;
      const proj = createCoordinateProjector({
        sourceWidth: img.naturalWidth,
        sourceHeight: img.naturalHeight,
        canvasWidth: out.width,
        canvasHeight: out.height,
        fit: "contain",
        mirrored: false,
      });
      ctx.fillStyle = "#0b0d14";
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(img, proj.drawRect.x, proj.drawRect.y, proj.drawRect.w, proj.drawRect.h);
    }

    ctx.drawImage(overlay, 0, 0);
    return out.toDataURL("image/png");
  };

  const handleCaptureSnapshot = () => {
    const dataUrl = captureCompositeDataUrl();
    if (!dataUrl) return;
    const payload = {
      productId: selectedProduct?.id,
      category: selectedProduct?.category,
      view: activeView,
      mode: "browser-realtime-preview",
      imageDataUrl: dataUrl,
      timestamp: new Date().toISOString(),
    };
    onTryOnResult?.(payload);
    emitWidgetEvent("tryon_result", payload);

    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `fitcheck-${selectedProduct?.id || "preview"}-${activeView}.png`;
    a.click();
  };

  const captureCleanPersonDataUrl = () => {
    const out = document.createElement("canvas");
    if (inputMode === "camera" && videoRef.current?.readyState >= 2) {
      const v = videoRef.current;
      out.width = v.videoWidth || 640;
      out.height = v.videoHeight || 480;
      const ctx = out.getContext("2d");
      if (facingMode === "user") {
        ctx.translate(out.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(v, 0, 0, out.width, out.height);
      return out.toDataURL("image/png");
    }
    if (inputMode === "photo" && photoImgRef.current?.complete && photoImgRef.current.naturalWidth > 0) {
      const img = photoImgRef.current;
      out.width = img.naturalWidth;
      out.height = img.naturalHeight;
      const ctx = out.getContext("2d");
      ctx.drawImage(img, 0, 0, out.width, out.height);
      return out.toDataURL("image/png");
    }
    return null;
  };

  const resolveGarmentDataUrl = async (src) => {
    if (!src) return null;
    if (src.startsWith("data:")) return src;
    try {
      const resp = await fetch(src);
      if (!resp.ok) return src;
      const blob = await resp.blob();
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    } catch {
      return src;
    }
  };

  const handleRunAiTryOn = async () => {
    setAiTryOnError("");
    if (!privacyConsent) {
      setAiTryOnError("Please check the privacy consent box before sending a frame.");
      return;
    }
    const personImage = captureCleanPersonDataUrl();
    if (!personImage || !currentGarmentSrc) {
      setAiTryOnError("Start camera or upload a photo and select a garment first.");
      return;
    }

    setAiTryOnLoading(true);
    try {
      const garmentImage = await resolveGarmentDataUrl(currentGarmentSrc);
      const res = await fetch(`${backendUrl}/api/tryon`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          personImage,
          garmentImage,
          category: selectedProduct?.category || "tshirt",
          view: activeView,
          privacyConsent: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Server returned HTTP ${res.status}`);
      }
      setAiTryOnResultUrl(data.resultImage);
      const payload = {
        productId: selectedProduct?.id,
        category: selectedProduct?.category,
        view: activeView,
        mode: data.provider || "self-hosted-vton",
        imageDataUrl: data.resultImage,
        timestamp: new Date().toISOString(),
      };
      onTryOnResult?.(payload);
      emitWidgetEvent("tryon_result", payload);
    } catch (err) {
      setAiTryOnError(err.message || "AI virtual try-on request failed.");
    } finally {
      setAiTryOnLoading(false);
    }
  };

  return (
    <div className="fc-shell">
      <header className="fc-topbar">
        <div className="fc-brand">
          <div className="fc-brand-dot" aria-hidden="true" />
          <div>
            <h1>
              FitCheck <span>AI</span>
            </h1>
            <p className="fc-subtitle">Virtual Try-On SDK · Fitting Room Prototype</p>
          </div>
        </div>

        <div className="fc-topbar-status">
          <span className={`fc-pill ${backendStatus === "connected" ? "is-ok" : "is-warn"}`}>
            API: {backendStatus === "connected" ? "Connected" : "Offline (local mode)"}
          </span>
          <span className="fc-pill fc-pill-subtle">
            SKU: {selectedProduct?.id || "—"}
          </span>
          <span className="fc-pill fc-pill-subtle">
            View: {activeView.toUpperCase()}
          </span>
        </div>
      </header>

      <main className="fc-workspace">
        <ClothingPanel
          products={products}
          selectedProduct={selectedProduct}
          onSelectProduct={handleSelectProduct}
          onUploadGarment={handleUploadGarment}
          activeView={activeView}
        />

        <FittingRoomViewport
          inputMode={inputMode}
          onChangeInputMode={handleChangeInputMode}
          cameraOn={cameraOn}
          cameraLoading={cameraLoading}
          cameraError={cameraError}
          facingMode={facingMode}
          canSwitchCamera={canSwitchCamera}
          onStartCamera={() => startCamera(facingMode)}
          onStopCamera={stopCamera}
          onSwitchCamera={handleSwitchCamera}
          uploadedPhotoUrl={uploadedPhotoUrl}
          onUploadPhoto={handleUploadPhoto}
          onClearPhoto={handleClearPhoto}
          onPhotoLoad={processStaticPhoto}
          videoRef={videoRef}
          photoImgRef={photoImgRef}
          canvasRef={canvasRef}
          bodyDetected={bodyDetected}
          modelStatus={modelStatus}
          activeView={activeView}
          autoFollowView={autoFollowView}
          onSelectView={(v) => {
            setAutoFollowView(false);
            setActiveView(v);
          }}
          onToggleAutoFollow={setAutoFollowView}
          detectedOrientation={detectedOrientation}
          hasCurrentViewAsset={hasCurrentViewAsset}
          showSkeleton={showSkeleton}
          onToggleSkeleton={setShowSkeleton}
          fitScale={fitScale}
          onChangeFitScale={setFitScale}
          garmentOpacity={garmentOpacity}
          onChangeGarmentOpacity={setGarmentOpacity}
          onCaptureSnapshot={handleCaptureSnapshot}
          tryOnStatus={tryOnStatus}
          privacyConsent={privacyConsent}
          onChangePrivacyConsent={setPrivacyConsent}
          aiTryOnLoading={aiTryOnLoading}
          aiTryOnError={aiTryOnError}
          aiTryOnResultUrl={aiTryOnResultUrl}
          onRunAiTryOn={handleRunAiTryOn}
          onClearAiResult={() => setAiTryOnResultUrl(null)}
        />

        <MeasurementsSizePanel
          referenceHeightCm={referenceHeightCm}
          onChangeReferenceHeight={setReferenceHeightCm}
          estimatedMeasurements={estimatedMeasurements}
          manualMeasurements={manualMeasurements}
          onChangeManualMeasurement={(metric, value) =>
            setManualMeasurements((prev) => ({ ...prev, [metric]: value }))
          }
          onClearManualMeasurements={() => setManualMeasurements({})}
          sizeCharts={sizeCharts}
          activeChartId={activeChartId}
          onSelectChartId={setActiveChartId}
          fitPreference={fitPreference}
          onChangeFitPreference={setFitPreference}
          sizeRecommendation={sizeRecommendation}
          onSaveSizeChart={handleSaveSizeChart}
        />
      </main>
    </div>
  );
}
