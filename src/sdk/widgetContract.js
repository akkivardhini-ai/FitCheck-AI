/**
 * FitCheck AI — Embeddable E-Commerce Widget / SDK Contract
 * Allows online stores (Amazon, Flipkart, Myntra, Shopify, custom storefronts)
 * to initialize the fitting room with product metadata and receive results.
 */

export const DEFAULT_BACKEND_URL = "http://localhost:5000";

export function parseInitialWidgetConfig() {
  if (typeof window === "undefined") return {};
  const params = new URLSearchParams(window.location.search);
  const config = {};

  if (params.get("productId")) config.productId = params.get("productId");
  if (params.get("brand")) config.brand = params.get("brand");
  if (params.get("category")) config.category = params.get("category");
  if (params.get("productImage")) config.productImage = params.get("productImage");
  if (params.get("productName")) config.productName = params.get("productName");
  if (params.get("backendUrl")) config.backendUrl = params.get("backendUrl");

  return config;
}

export function emitWidgetEvent(type, payload) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(`fitcheck:${type}`, { detail: payload }));
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: `FITCHECK_${type.toUpperCase()}`, payload }, "*");
  }
}

export function registerGlobalSDK(handlers) {
  if (typeof window === "undefined") return () => {};
  window.FitCheckSDK = {
    version: "0.2.0-prototype",
    init: (config) => handlers.onInit?.(config),
    getSnapshot: () => handlers.onSnapshot?.(),
  };

  const onMessage = (event) => {
    if (!event?.data || typeof event.data !== "object") return;
    if (event.data.type === "FITCHECK_INIT" && event.data.payload) {
      handlers.onInit?.(event.data.payload);
    }
  };

  window.addEventListener("message", onMessage);
  return () => {
    window.removeEventListener("message", onMessage);
  };
}
