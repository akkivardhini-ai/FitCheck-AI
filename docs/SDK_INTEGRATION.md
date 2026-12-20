# FitCheck AI — E-Commerce Widget / SDK Integration Guide

FitCheck AI is structured as an embeddable virtual fitting room widget/SDK for e-commerce platforms (such as Amazon, Flipkart, Myntra, or custom storefronts), not a standalone shopping website.

## React Component Usage

```jsx
import { FitCheckWidget } from "./sdk/FitCheckWidget";

function ProductPage({ product, brandSizeChart }) {
  return (
    <FitCheckWidget
      productId={product.id}
      productName={product.name}
      brand={product.brand}
      category={product.category} // "tshirt" | "shirt" | "dress" | "pants" | "jacket"
      productImage={product.imageUrl}
      productViews={product.views} // Optional: { front, left, right, back }
      sizeChart={brandSizeChart}
      backendUrl="http://localhost:5000"
      onTryOnResult={(result) => {
        console.log("Try-on snapshot:", result);
      }}
      onSizeRecommendation={(recommendation) => {
        console.log("Recommended size:", recommendation);
      }}
      onClose={() => {
        console.log("Widget closed");
      }}
    />
  );
}
```

## Widget Contract (`src/sdk/widgetContract.js`)

### Inputs
- `productId`: Unique SKU / product identifier from the host store
- `productName`: Display name of the garment
- `brand`: Brand identifier for matching size charts
- `category`: `"tshirt" | "shirt" | "dress" | "pants" | "jacket"`
- `productImage`: Primary garment image URL or data/object URL
- `productViews`: Optional multi-view map `{ front, left, right, back }`
- `sizeChart`: Optional product- or brand-specific size chart overriding backend defaults
- `backendUrl`: Express API base URL (defaults to `http://localhost:5000`)

### Outputs (Callbacks + `window.FitCheckSDK` / `postMessage`)
- `onTryOnResult({ productId, category, mode, view, imageDataUrl, timestamp })`
- `onSizeRecommendation({ productId, brand, recommendedSize, confidence, alternatives, reasons, incomplete })`
- `onError({ code, message })`

## Browser Embed / `postMessage` Bridge

When embedded inside an `<iframe>` or modal overlay on an external store:
- Host page can send `{ type: "FITCHECK_INIT", payload: { productId, productImage, category, brand, sizeChart } }`
- Widget responds with `{ type: "FITCHECK_SIZE_RESULT", payload: ... }` and `{ type: "FITCHECK_TRYON_RESULT", payload: ... }`
- Only valid messages are processed, and private camera frames are never transmitted automatically.
