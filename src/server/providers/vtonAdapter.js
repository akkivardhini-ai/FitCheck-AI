
const SUPPORTED_MODELS = {
  "fashn-vton": {
    name: "FASHN VTON",
    endpointRequired: true,
  },
};

function getProviderConfig() {
  const endpoint = (process.env.VTON_PROVIDER_URL || "").trim();

  return {
    configured: Boolean(endpoint),
    endpoint,
    providerType: process.env.VTON_PROVIDER_TYPE || "fashn-vton",
  };
}

function getTryOnStatus() {
  const config = getProviderConfig();

  return {
    diffusionAvailable: config.configured,
    activeProvider: config.configured
      ? config.providerType
      : "browser-realtime-preview",
    mode: config.configured
      ? "self-hosted-gpu-vton"
      : "local-preview",
    message: config.configured
      ? "GPU try-on endpoint configured."
      : "GPU server not connected. Using browser preview.",
  };
}

async function runVirtualTryOn({
  personImage,
  garmentImage,
  category = "tshirt",
  view = "front",
}) {
  const config = getProviderConfig();

  if (!config.configured) {
    const error = new Error(
      "GPU virtual try-on server is not configured."
    );
    error.statusCode = 503;
    error.code = "VTON_SERVER_NOT_CONFIGURED";
    throw error;
  }

  const response = await fetch(config.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      personImage,
      garmentImage,
      category,
      view,
      model: config.providerType,
    }),
    signal: AbortSignal.timeout(120000),
  });

  if (!response.ok) {
    throw new Error(
      `AI try-on server failed: HTTP ${response.status}`
    );
  }

  const result = await response.json();

  if (!result.resultImage) {
    throw new Error("AI server did not return resultImage.");
  }

  return {
    resultImage: result.resultImage,
    provider: config.providerType,
    category,
    view,
  };
}

module.exports = {
  getTryOnStatus,
  runVirtualTryOn,
};
done
