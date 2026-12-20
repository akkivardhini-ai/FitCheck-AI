/**
 * FitCheck AI — Pose-Aligned Mesh Garment Renderer (Real-Time Preview)
 *
 * IMPORTANT: This is a real-time browser preview engine combining:
 *   - MediaPipe 33-point pose landmark mapping (category-aware)
 *   - Piecewise affine triangle-mesh warping (avoids rigid single-rectangle rotation)
 *   - Edge-connected white background removal for flat-lay garment images
 *   - Cylindrical lighting/shading & torso yaw foreshortening
 *   - Optional ImageSegmenter silhouette clipping
 *   - Proper object-fit ("cover" / "contain") & mirror coordinate projection
 *
 * It is NOT a diffusion-based photorealistic virtual try-on generator.
 * For photorealistic try-on, connect a self-hosted GPU VTON server (see docs/MODELS_AND_DATASETS.md).
 */

const processedImageCache = new Map();

/**
 * Flood-fill removes uniform light/white studio backgrounds connected to image borders,
 * preserving white interior details (e.g., buttons, graphics, white stripes).
 */
export function prepareGarmentCanvas(image, cacheKey) {
  if (!image) return null;
  if (cacheKey && processedImageCache.has(cacheKey)) {
    return processedImageCache.get(cacheKey);
  }

  const maxDim = 512;
  const scale = Math.min(1, maxDim / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height));
  const w = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
  const h = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));

  const off = document.createElement("canvas");
  off.width = w;
  off.height = h;
  const ctx = off.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, w, h);

  try {
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // Sample corners to decide if the garment has a solid light studio background
    const cornerIndices = [
      0,
      (w - 1) * 4,
      (h - 1) * w * 4,
      ((h - 1) * w + (w - 1)) * 4,
    ];
    const opaqueWhiteCorners = cornerIndices.filter((idx) => {
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      return a > 220 && r > 232 && g > 232 && b > 232;
    }).length;

    if (opaqueWhiteCorners >= 3) {
      const visited = new Uint8Array(w * h);
      const queue = [];

      const pushIfBg = (x, y) => {
        if (x < 0 || y < 0 || x >= w || y >= h) return;
        const pos = y * w + x;
        if (visited[pos]) return;
        const idx = pos * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        // Neutral near-white/light-gray studio backdrop
        if (lum > 222 && maxC - minC < 24) {
          visited[pos] = 1;
          queue.push(pos);
        }
      };

      for (let x = 0; x < w; x++) {
        pushIfBg(x, 0);
        pushIfBg(x, h - 1);
      }
      for (let y = 0; y < h; y++) {
        pushIfBg(0, y);
        pushIfBg(w - 1, y);
      }

      let head = 0;
      while (head < queue.length) {
        const pos = queue[head++];
        const x = pos % w;
        const y = (pos - x) / w;
        const idx = pos * 4;
        const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        // Feather transition near edges
        if (lum > 238) {
          data[idx + 3] = 0;
        } else {
          data[idx + 3] = Math.round(((238 - lum) / 16) * 255);
        }
        pushIfBg(x + 1, y);
        pushIfBg(x - 1, y);
        pushIfBg(x, y + 1);
        pushIfBg(x, y - 1);
      }

      ctx.putImageData(imgData, 0, 0);
    }
  } catch {
    // Tainted cross-origin canvas fallback — return original image canvas unmodified
  }

  // Tightly compute non-transparent content bounding box so warping aligns garments accurately
  let bbox = { x: 0, y: 0, w, h };
  try {
    const imgData = ctx.getImageData(0, 0, w, h).data;
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (imgData[(y * w + x) * 4 + 3] > 28) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX > minX && maxY > minY) {
      bbox = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }
  } catch {
    // Fallback to full canvas
  }

  const prepared = { canvas: off, width: w, height: h, bbox };
  if (cacheKey) {
    if (processedImageCache.size > 16) {
      const oldest = processedImageCache.keys().next().value;
      processedImageCache.delete(oldest);
    }
    processedImageCache.set(cacheKey, prepared);
  }
  return prepared;
}

/**
 * Compute mapping from normalized landmark coordinates (0..1) into displayed canvas coordinates,
 * matching CSS object-fit: cover or contain, plus optional horizontal mirroring.
 */
export function createCoordinateProjector({
  sourceWidth,
  sourceHeight,
  canvasWidth,
  canvasHeight,
  fit = "cover",
  mirrored = false,
}) {
  const srcRatio = sourceWidth / Math.max(1, sourceHeight);
  const dstRatio = canvasWidth / Math.max(1, canvasHeight);

  let drawW;
  let drawH;
  if (fit === "contain") {
    if (srcRatio > dstRatio) {
      drawW = canvasWidth;
      drawH = canvasWidth / srcRatio;
    } else {
      drawH = canvasHeight;
      drawW = canvasHeight * srcRatio;
    }
  } else {
    // cover
    if (srcRatio > dstRatio) {
      drawH = canvasHeight;
      drawW = canvasHeight * srcRatio;
    } else {
      drawW = canvasWidth;
      drawH = canvasWidth / srcRatio;
    }
  }

  const offsetX = (canvasWidth - drawW) / 2;
  const offsetY = (canvasHeight - drawH) / 2;

  return {
    project(lm) {
      const nx = mirrored ? 1 - lm.x : lm.x;
      return {
        x: offsetX + nx * drawW,
        y: offsetY + lm.y * drawH,
        z: lm.z || 0,
        visibility: lm.visibility ?? 1,
      };
    },
    drawRect: { x: offsetX, y: offsetY, w: drawW, h: drawH },
  };
}

/**
 * Draw a textured triangle using affine transform clipping.
 */
function drawTexturedTriangle(ctx, img, s0, s1, s2, d0, d1, d2) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(d0.x, d0.y);
  ctx.lineTo(d1.x, d1.y);
  ctx.lineTo(d2.x, d2.y);
  ctx.closePath();
  ctx.clip();

  const denom =
    s0.x * (s1.y - s2.y) + s1.x * (s2.y - s0.y) + s2.x * (s0.y - s1.y);
  if (Math.abs(denom) < 1e-4) {
    ctx.restore();
    return;
  }

  const m11 =
    (d0.x * (s1.y - s2.y) + d1.x * (s2.y - s0.y) + d2.x * (s0.y - s1.y)) / denom;
  const m12 =
    (d0.x * (s2.x - s1.x) + d1.x * (s0.x - s2.x) + d2.x * (s1.x - s0.x)) / denom;
  const m13 =
    (d0.x * (s1.x * s2.y - s2.x * s1.y) +
      d1.x * (s2.x * s0.y - s0.x * s2.y) +
      d2.x * (s0.x * s1.y - s1.x * s0.y)) /
    denom;

  const m21 =
    (d0.y * (s1.y - s2.y) + d1.y * (s2.y - s0.y) + d2.y * (s0.y - s1.y)) / denom;
  const m22 =
    (d0.y * (s2.x - s1.x) + d1.y * (s0.x - s2.x) + d2.y * (s1.x - s0.x)) / denom;
  const m23 =
    (d0.y * (s1.x * s2.y - s2.x * s1.y) +
      d1.y * (s2.x * s0.y - s0.x * s2.y) +
      d2.y * (s0.x * s1.y - s1.x * s0.y)) /
    denom;

  ctx.transform(m11, m21, m12, m22, m13, m23);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

function drawWarpedQuad(ctx, img, srcQuad, dstQuad) {
  // Subtle overlap expansion to prevent hairline seams between triangles
  const expand = (p, center, amt = 0.6) => {
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / len) * amt, y: p.y + (dy / len) * amt };
  };
  const cx = (dstQuad[0].x + dstQuad[1].x + dstQuad[2].x + dstQuad[3].x) / 4;
  const cy = (dstQuad[0].y + dstQuad[1].y + dstQuad[2].y + dstQuad[3].y) / 4;
  const c = { x: cx, y: cy };
  const d0 = expand(dstQuad[0], c);
  const d1 = expand(dstQuad[1], c);
  const d2 = expand(dstQuad[2], c);
  const d3 = expand(dstQuad[3], c);

  drawTexturedTriangle(ctx, img, srcQuad[0], srcQuad[1], srcQuad[2], d0, d1, d2);
  drawTexturedTriangle(ctx, img, srcQuad[0], srcQuad[2], srcQuad[3], d0, d2, d3);
}

function addVec(a, b, s = 1) {
  return { x: a.x + b.x * s, y: a.y + b.y * s };
}

function subVec(a, b) {
  return { x: a.x - b.x, y: a.y - b.y };
}

function lerpPt(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/**
 * Draw cylindrical fabric shading over warped polygon for grounded realism.
 */
function applyFabricShading(ctx, poly, alpha = 0.22) {
  const minX = Math.min(...poly.map((p) => p.x));
  const maxX = Math.max(...poly.map((p) => p.x));
  const minY = Math.min(...poly.map((p) => p.y));
  const maxY = Math.max(...poly.map((p) => p.y));

  ctx.save();
  ctx.beginPath();
  poly.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.clip();

  const hGrad = ctx.createLinearGradient(minX, 0, maxX, 0);
  hGrad.addColorStop(0, `rgba(0,0,0,${alpha})`);
  hGrad.addColorStop(0.24, `rgba(255,255,255,${alpha * 0.18})`);
  hGrad.addColorStop(0.5, "rgba(255,255,255,0)");
  hGrad.addColorStop(0.76, `rgba(0,0,0,${alpha * 0.14})`);
  hGrad.addColorStop(1, `rgba(0,0,0,${alpha * 1.1})`);
  ctx.fillStyle = hGrad;
  ctx.fillRect(minX, minY, maxX - minX, maxY - minY);

  const vGrad = ctx.createLinearGradient(0, minY, 0, maxY);
  vGrad.addColorStop(0, `rgba(255,255,255,${alpha * 0.22})`);
  vGrad.addColorStop(0.35, "rgba(0,0,0,0)");
  vGrad.addColorStop(1, `rgba(0,0,0,${alpha * 0.6})`);
  ctx.fillStyle = vGrad;
  ctx.fillRect(minX, minY, maxX - minX, maxY - minY);
  ctx.restore();
}

/**
 * Render pose skeleton overlay cleanly in projected canvas coordinates.
 */
export function drawPoseSkeleton(ctx, landmarks, projector) {
  const connections = [
    [11, 12], [11, 13], [13, 15],
    [12, 14], [14, 16], [11, 23],
    [12, 24], [23, 24], [23, 25],
    [25, 27], [24, 26], [26, 28],
  ];

  ctx.save();
  ctx.strokeStyle = "rgba(110, 231, 183, 0.85)";
  ctx.lineWidth = 2.5;

  connections.forEach(([a, b]) => {
    const pa = landmarks[a];
    const pb = landmarks[b];
    if (!pa || !pb) return;
    if ((pa.visibility ?? 1) < 0.35 || (pb.visibility ?? 1) < 0.35) return;
    const da = projector.project(pa);
    const db = projector.project(pb);
    ctx.beginPath();
    ctx.moveTo(da.x, da.y);
    ctx.lineTo(db.x, db.y);
    ctx.stroke();
  });

  landmarks.forEach((lm, idx) => {
    if (idx < 11 || (lm.visibility ?? 1) < 0.4) return;
    const p = projector.project(lm);
    ctx.fillStyle = idx === 11 || idx === 12 || idx === 23 || idx === 24 ? "#c4b5fd" : "#34d399";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
}

/**
 * Render a garment warped to body landmarks using piecewise affine mesh quads.
 */
export function drawWarpedGarment({
  ctx,
  preparedGarment,
  landmarks,
  projector,
  category = "tshirt",
  orientation = { view: "front", yawDeg: 0 },
  fitScale = 1,
  opacity = 0.96,
  flipHorizontal = false,
}) {
  if (!preparedGarment || !landmarks || landmarks.length < 25) return;

  const { canvas: rawImg, bbox } = preparedGarment;
  let img = rawImg;
  if (flipHorizontal) {
    const flipped = document.createElement("canvas");
    flipped.width = rawImg.width;
    flipped.height = rawImg.height;
    const fCtx = flipped.getContext("2d");
    fCtx.translate(flipped.width, 0);
    fCtx.scale(-1, 1);
    fCtx.drawImage(rawImg, 0, 0);
    img = flipped;
  }

  // Ensure left/right ordering matches viewer's left -> right regardless of mirroring
  const rawS11 = projector.project(landmarks[11]);
  const rawS12 = projector.project(landmarks[12]);
  const rawH23 = projector.project(landmarks[23]);
  const rawH24 = projector.project(landmarks[24]);
  const swapLR = rawS11.x > rawS12.x;

  const sL = swapLR ? rawS12 : rawS11;
  const sR = swapLR ? rawS11 : rawS12;
  const hL = swapLR ? rawH24 : rawH23;
  const hR = swapLR ? rawH23 : rawH24;
  const kL = projector.project(landmarks[swapLR ? 26 : 25]);
  const kR = projector.project(landmarks[swapLR ? 25 : 26]);
  const aL = projector.project(landmarks[swapLR ? 28 : 27]);
  const aR = projector.project(landmarks[swapLR ? 27 : 28]);

  const shoulderDir = subVec(sR, sL);
  const shoulderSpan = Math.hypot(shoulderDir.x, shoulderDir.y);
  if (shoulderSpan < 14) return;

  const sUnit = { x: shoulderDir.x / shoulderSpan, y: shoulderDir.y / shoulderSpan };
  const sCenter = lerpPt(sL, sR, 0.5);
  const hCenter = lerpPt(hL, hR, 0.5);
  const upDir = {
    x: sCenter.x - hCenter.x,
    y: sCenter.y - hCenter.y,
  };
  const torsoLen = Math.hypot(upDir.x, upDir.y) || shoulderSpan * 1.45;
  const uUnit = { x: upDir.x / torsoLen, y: upDir.y / torsoLen };

  // Side-view foreshortening factor so garments respond naturally when turning
  const isSide = orientation.view === "left" || orientation.view === "right";
  const widthFactor = isSide ? 0.85 : 1.0;

  ctx.save();
  ctx.globalAlpha = opacity;

  const sx0 = bbox.x;
  const sy0 = bbox.y;
  const sx1 = bbox.x + bbox.w;
  const sy1 = bbox.y + bbox.h;
  const sxMid = bbox.x + bbox.w * 0.5;

  if (category === "pants") {
    const hipDir = subVec(hR, hL);
    const hipSpan = Math.hypot(hipDir.x, hipDir.y);
    if (hipSpan < 10) {
      ctx.restore();
      return;
    }
    const hUnit = { x: hipDir.x / hipSpan, y: hipDir.y / hipSpan };
    const legVis = Math.min(kL.visibility, kR.visibility, aL.visibility, aR.visibility);

    const kLUse = legVis > 0.35 ? kL : addVec(hL, uUnit, -torsoLen * 0.9);
    const kRUse = legVis > 0.35 ? kR : addVec(hR, uUnit, -torsoLen * 0.9);
    const aLUse = legVis > 0.35 ? aL : addVec(hL, uUnit, -torsoLen * 1.75);
    const aRUse = legVis > 0.35 ? aR : addVec(hR, uUnit, -torsoLen * 1.75);

    const padHip = hipSpan * 0.3 * fitScale * widthFactor;
    const padKnee = hipSpan * 0.24 * fitScale;
    const padAnkle = hipSpan * 0.2 * fitScale;

    const waistL = addVec(addVec(hL, hUnit, -padHip), uUnit, torsoLen * 0.08);
    const waistR = addVec(addVec(hR, hUnit, padHip), uUnit, torsoLen * 0.08);
    const kneeLOut = addVec(kLUse, hUnit, -padKnee);
    const kneeLIn = addVec(kLUse, hUnit, padKnee * 0.7);
    const kneeROut = addVec(kRUse, hUnit, padKnee);
    const kneeRIn = addVec(kRUse, hUnit, -padKnee * 0.7);
    const ankleLOut = addVec(aLUse, hUnit, -padAnkle);
    const ankleLIn = addVec(aLUse, hUnit, padAnkle * 0.85);
    const ankleROut = addVec(aRUse, hUnit, padAnkle);
    const ankleRIn = addVec(aRUse, hUnit, -padAnkle * 0.85);

    const crotch = addVec(lerpPt(hL, hR, 0.5), uUnit, -torsoLen * 0.28);
    const upperKneeL = lerpPt(waistL, kneeLOut, 0.35);
    const upperKneeR = lerpPt(waistR, kneeROut, 0.35);

    const syCrotch = sy0 + bbox.h * 0.34;
    const syKnee = sy0 + bbox.h * 0.68;

    // Waistband -> crotch
    drawWarpedQuad(
      ctx,
      img,
      [
        { x: sx0, y: sy0 },
        { x: sx1, y: sy0 },
        { x: sx1, y: syCrotch },
        { x: sx0, y: syCrotch },
      ],
      [waistL, waistR, upperKneeR, upperKneeL]
    );

    // Left leg upper + lower
    drawWarpedQuad(
      ctx,
      img,
      [
        { x: sx0, y: syCrotch },
        { x: sxMid, y: syCrotch },
        { x: sxMid, y: syKnee },
        { x: sx0, y: syKnee },
      ],
      [upperKneeL, crotch, kneeLIn, kneeLOut]
    );
    drawWarpedQuad(
      ctx,
      img,
      [
        { x: sx0, y: syKnee },
        { x: sxMid, y: syKnee },
        { x: sxMid, y: sy1 },
        { x: sx0, y: sy1 },
      ],
      [kneeLOut, kneeLIn, ankleLIn, ankleLOut]
    );

    // Right leg upper + lower
    drawWarpedQuad(
      ctx,
      img,
      [
        { x: sxMid, y: syCrotch },
        { x: sx1, y: syCrotch },
        { x: sx1, y: syKnee },
        { x: sxMid, y: syKnee },
      ],
      [crotch, upperKneeR, kneeROut, kneeRIn]
    );
    drawWarpedQuad(
      ctx,
      img,
      [
        { x: sxMid, y: syKnee },
        { x: sx1, y: syKnee },
        { x: sx1, y: sy1 },
        { x: sxMid, y: sy1 },
      ],
      [kneeRIn, kneeROut, ankleROut, ankleRIn]
    );

    applyFabricShading(ctx, [waistL, waistR, ankleROut, ankleLOut], 0.16);
    ctx.restore();
    return;
  }

  // Upper-body & full-dress categories
  const isDress = category === "dress";
  const isJacket = category === "jacket";
  const padShoulder = shoulderSpan * (isJacket ? 0.56 : 0.48) * fitScale * widthFactor;
  const padHip = shoulderSpan * (isDress ? 0.72 : isJacket ? 0.44 : 0.38) * fitScale * widthFactor;

  const topLift = torsoLen * (isDress ? 0.14 : 0.22);
  const hemDrop = torsoLen * (isDress ? 1.15 : isJacket ? 0.22 : 0.16);

  const topL = addVec(addVec(sL, sUnit, -padShoulder), uUnit, topLift);
  const topR = addVec(addVec(sR, sUnit, padShoulder), uUnit, topLift);
  const chestL = addVec(lerpPt(sL, hL, 0.36), sUnit, -padShoulder * 0.92);
  const chestR = addVec(lerpPt(sR, hR, 0.36), sUnit, padShoulder * 0.92);
  const waistL = addVec(lerpPt(sL, hL, 0.78), sUnit, -padHip * 0.74);
  const waistR = addVec(lerpPt(sR, hR, 0.78), sUnit, padHip * 0.74);

  const bottomL = addVec(
    addVec(hL, sUnit, -padHip * (isDress ? 1.25 : 0.92)),
    uUnit,
    -hemDrop
  );
  const bottomR = addVec(
    addVec(hR, sUnit, padHip * (isDress ? 1.25 : 0.92)),
    uUnit,
    -hemDrop
  );

  const syChest = sy0 + bbox.h * 0.35;
  const syWaist = sy0 + bbox.h * (isDress ? 0.44 : 0.72);

  // 3 horizontal bands (shoulders->chest, chest->waist, waist->hem) split into 6 triangles
  drawWarpedQuad(
    ctx,
    img,
    [
      { x: sx0, y: sy0 },
      { x: sx1, y: sy0 },
      { x: sx1, y: syChest },
      { x: sx0, y: syChest },
    ],
    [topL, topR, chestR, chestL]
  );

  drawWarpedQuad(
    ctx,
    img,
    [
      { x: sx0, y: syChest },
      { x: sx1, y: syChest },
      { x: sx1, y: syWaist },
      { x: sx0, y: syWaist },
    ],
    [chestL, chestR, waistR, waistL]
  );

  drawWarpedQuad(
    ctx,
    img,
    [
      { x: sx0, y: syWaist },
      { x: sx1, y: syWaist },
      { x: sx1, y: sy1 },
      { x: sx0, y: sy1 },
    ],
    [waistL, waistR, bottomR, bottomL]
  );

  // Grounded cylindrical fabric shading
  applyFabricShading(
    ctx,
    [topL, topR, chestR, waistR, bottomR, bottomL, waistL, chestL],
    isJacket ? 0.24 : 0.18
  );

  ctx.restore();
}
