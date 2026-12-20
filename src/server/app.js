require("dotenv").config();

const fs = require("fs");
const path = require("path");
const express = require("express");
const cors = require("cors");

const { getTryOnStatus, runVirtualTryOn } = require("./providers/vtonAdapter");
const { recommendSize } = require("./utils/sizeEngine");

const app = express();
const PORT = Number(process.env.PORT) || 5000;

const CATALOG_PATH = path.join(__dirname, "data", "catalog.json");
const SIZE_CHARTS_PATH = path.join(__dirname, "data", "sizeCharts.json");
const ORIGINAL_TSHIRT_PATH = path.resolve(__dirname, "..", "tshirt.png.png");

function validateSizeChartSizes(sizes) {
  if (!sizes || typeof sizes !== "object" || Array.isArray(sizes)) {
    return "Field sizes must be a non-empty object mapping size labels to metric ranges.";
  }
  const labels = Object.keys(sizes);
  if (labels.length === 0) {
    return "Size chart must define at least one size label (e.g., S, M, L).";
  }
  for (const label of labels) {
    const metrics = sizes[label];
    if (!metrics || typeof metrics !== "object" || Array.isArray(metrics)) {
      return `Size "${label}" must be an object of measurement ranges.`;
    }
    const metricKeys = Object.keys(metrics);
    if (metricKeys.length === 0) {
      return `Size "${label}" must include at least one measurement range.`;
    }
    for (const metric of metricKeys) {
      const range = metrics[metric];
      if (
        !Array.isArray(range) ||
        range.length !== 2 ||
        !Number.isFinite(Number(range[0])) ||
        !Number.isFinite(Number(range[1])) ||
        Number(range[0]) <= 0 ||
        Number(range[1]) < Number(range[0])
      ) {
        return `Size "${label}" metric "${metric}" must be a valid [min, max] positive number range with min <= max.`;
      }
    }
  }
  return null;
}

function loadJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch (err) {
    console.warn(`Could not read ${filePath}, using fallback:`, err.message);
    return fallback;
  }
}

function saveJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}

let catalog = loadJson(CATALOG_PATH, []);
let sizeCharts = loadJson(SIZE_CHARTS_PATH, []);

app.use(cors());
app.use(express.json({ limit: "12mb" }));

// Preserved root endpoint expected by existing frontend
app.get("/", (req, res) => {
  res.send("FitCheck AI Backend is running!");
});

// Serve the original project t-shirt directly so /api/catalog has no 404 image path
app.get("/garments/tshirt-black.png", (req, res) => {
  if (fs.existsSync(ORIGINAL_TSHIRT_PATH)) {
    return res.sendFile(ORIGINAL_TSHIRT_PATH);
  }
  return res.status(404).json({ error: "Default t-shirt asset not found." });
});

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    service: "FitCheck AI SDK Backend",
    timestamp: new Date().toISOString(),
    catalogCount: catalog.length,
    sizeChartCount: sizeCharts.length,
    tryOn: getTryOnStatus(),
  });
});

// E-commerce product catalog endpoints
app.get("/api/catalog", (req, res) => {
  const { category } = req.query;
  const items = category
    ? catalog.filter((item) => item.category === String(category).toLowerCase())
    : catalog;
  res.json({ products: items });
});

app.get("/api/catalog/:productId", (req, res) => {
  const item = catalog.find((p) => p.id === req.params.productId);
  if (!item) {
    return res.status(404).json({ error: "Product not found in catalog." });
  }
  const chart =
    sizeCharts.find((c) => c.id === item.chartId) ||
    sizeCharts.find((c) => c.brand === item.brand && c.category === item.category) ||
    null;
  res.json({ product: item, sizeChart: chart });
});

// Brand & product size chart endpoints (read, create, update)
app.get("/api/size-charts", (req, res) => {
  const { brand, category, productId } = req.query;
  let filtered = sizeCharts;
  if (brand) {
    filtered = filtered.filter(
      (c) => c.brand.toLowerCase() === String(brand).toLowerCase()
    );
  }
  if (category) {
    filtered = filtered.filter(
      (c) => c.category.toLowerCase() === String(category).toLowerCase()
    );
  }
  if (productId) {
    filtered = filtered.filter((c) => c.productId === String(productId));
  }
  res.json({ sizeCharts: filtered });
});

app.post("/api/size-charts", (req, res) => {
  const { id, brand, productId, name, category, sizes, unit } = req.body || {};
  if (!brand || !category) {
    return res.status(400).json({
      error: "Fields brand, category, and sizes object are required.",
    });
  }
  const sizesError = validateSizeChartSizes(sizes);
  if (sizesError) {
    return res.status(400).json({ error: sizesError });
  }

  const chartId =
    id ||
    `${String(brand).toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${String(category).toLowerCase()}-${Date.now().toString(36)}`;

  const existingIndex = sizeCharts.findIndex((c) => c.id === chartId);
  const newChart = {
    id: chartId,
    brand: String(brand).trim(),
    productId: productId ? String(productId).trim() : null,
    name: name ? String(name).trim() : `${brand} — ${category}`,
    category: String(category).toLowerCase(),
    unit: unit || "cm",
    sizes,
  };

  if (existingIndex >= 0) {
    sizeCharts[existingIndex] = newChart;
  } else {
    sizeCharts.push(newChart);
  }

  try {
    saveJson(SIZE_CHARTS_PATH, sizeCharts);
  } catch (err) {
    console.warn("Could not persist sizeCharts.json:", err.message);
  }

  res.status(existingIndex >= 0 ? 200 : 201).json({ sizeChart: newChart });
});

app.put("/api/size-charts/:id", (req, res) => {
  const idx = sizeCharts.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: "Size chart not found." });
  }
  const current = sizeCharts[idx];
  const { brand, productId, name, category, sizes, unit } = req.body || {};
  if (sizes !== undefined) {
    const sizesError = validateSizeChartSizes(sizes);
    if (sizesError) {
      return res.status(400).json({ error: sizesError });
    }
  }
  const updated = {
    id: current.id,
    brand: brand !== undefined ? String(brand).trim() : current.brand,
    productId:
      productId !== undefined
        ? productId
          ? String(productId).trim()
          : null
        : current.productId,
    name: name !== undefined ? String(name).trim() : current.name,
    category:
      category !== undefined ? String(category).toLowerCase() : current.category,
    unit: unit !== undefined ? String(unit).trim() || "cm" : current.unit || "cm",
    sizes: sizes !== undefined ? sizes : current.sizes,
  };
  sizeCharts[idx] = updated;

  try {
    saveJson(SIZE_CHARTS_PATH, sizeCharts);
  } catch (err) {
    console.warn("Could not persist sizeCharts.json:", err.message);
  }

  res.json({ sizeChart: updated });
});

// Size recommendation endpoint
app.post("/api/size-recommend", (req, res) => {
  const {
    measurements,
    measurementSources,
    chartId,
    productId,
    brand,
    category,
    fitPreference,
    customSizeChart,
  } = req.body || {};

  let chart = customSizeChart || null;
  if (!chart && chartId) {
    chart = sizeCharts.find((c) => c.id === chartId);
  }
  if (!chart && productId) {
    chart = sizeCharts.find((c) => c.productId === productId);
  }
  if (!chart && brand && category) {
    chart = sizeCharts.find(
      (c) =>
        c.brand.toLowerCase() === String(brand).toLowerCase() &&
        c.category.toLowerCase() === String(category).toLowerCase()
    );
  }
  if (!chart && category) {
    chart = sizeCharts.find(
      (c) => c.category.toLowerCase() === String(category).toLowerCase()
    );
  }

  const result = recommendSize({
    measurements,
    measurementSources,
    sizeChart: chart,
    category: category || chart?.category || "tshirt",
    fitPreference: fitPreference || "regular",
  });

  res.json(result);
});

// Open-source AI virtual try-on status & inference adapter
app.get("/api/tryon/status", (req, res) => {
  res.json(getTryOnStatus());
});

app.post("/api/tryon", async (req, res) => {
  try {
    const { personImage, garmentImage, category, view, privacyConsent } =
      req.body || {};

    if (!privacyConsent) {
      return res.status(403).json({
        error:
          "Explicit user privacy consent is required before sending photographs to an external/self-hosted VTON server.",
        code: "PRIVACY_CONSENT_REQUIRED",
      });
    }

    if (!personImage || !garmentImage) {
      return res.status(400).json({
        error: "Both personImage and garmentImage are required.",
        code: "MISSING_INPUTS",
      });
    }

    const result = await runVirtualTryOn({
      personImage,
      garmentImage,
      category,
      view,
    });

    res.json(result);
  } catch (error) {
    res.status(error.statusCode || 500).json({
      error: error.message || "Virtual try-on request failed.",
      code: error.code || "VTON_ERROR",
    });
  }
});

// Anywear real-time virtual try-on session
app.post("/api/anywear/live", async (req, res) => {
  try {
    const apiKey = process.env.ANYWEAR_API_KEY;
    const { imageUrl, resolution = "540p" } = req.body || {};

    if (!apiKey) {
      return res.status(500).json({
        error: "ANYWEAR_API_KEY is missing in the server .env file.",
      });
    }

    if (
      typeof imageUrl !== "string" ||
      !/^https?:\/\/|^data:image\/(jpeg|png|webp);base64,/i.test(imageUrl)
    ) {
      return res.status(400).json({
        error: "A valid garment image URL or image data URL is required.",
      });
    }

    const requestBody = {
      image_url: imageUrl,
      editing_type: "virtual_tryon",
      resolution,
    };

    if (Buffer.byteLength(JSON.stringify(requestBody), "utf8") >= 4 * 1024 * 1024) {
      return res.status(413).json({
        error: "Garment image request must be smaller than 4 MB. Use an image URL.",
      });
    }

    const response = await fetch(
      "https://api.anywear.studio/live/s_editing/realtime",
      {
        method: "POST",
        headers: {
          Authorization: apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(requestBody),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: data.message || data.reason || "Anywear session creation failed.",
        details: data,
      });
    }

    res.json(data);
  } catch (error) {
    console.error("Anywear session error:", error.message);
    res.status(500).json({
      error: "Could not create Anywear live session.",
    });
  }
});

// Legacy route preserved so callers receive a clear explanation (no paid AnyWear calls)
app.post("/api/live", (req, res) => {
  res.status(501).json({
    error:
      "Paid AnyWear API integration is disabled in FitCheck AI. Use client-side MediaPipe preview or configure a self-hosted open-source VTON server via POST /api/tryon.",
    code: "ANYWEAR_DISABLED",
  });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`FitCheck AI backend running on http://localhost:${PORT}`);
  });
}

module.exports = app;
