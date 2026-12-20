/**
 * FitCheck AI — Local Product Catalog & Fallback Size Charts
 * Imports the user's original src/tshirt.png.png directly so Vite bundles it
 * cleanly without deleting or renaming existing assets.
 */

import originalTshirtImg from "../tshirt.png.png";

export const GARMENT_CATEGORIES = [
  { id: "all", label: "All" },
  { id: "tshirt", label: "T-Shirts" },
  { id: "shirt", label: "Shirts" },
  { id: "dress", label: "Dresses" },
  { id: "pants", label: "Pants" },
  { id: "jacket", label: "Jackets" },
];

export const DEFAULT_CATALOG = [
  {
    id: "FC-TSH-001",
    name: "Classic Crew Neck T-Shirt",
    brand: "FitCheck Basics",
    category: "tshirt",
    color: "Jet Black",
    fitType: "regular",
    image: originalTshirtImg,
    views: {
      front: originalTshirtImg,
    },
    chartId: "fitcheck-basics-tops",
    description: "Original project black cotton crew-neck tee (front view only).",
  },
  {
    id: "FC-SHIRT-002",
    name: "Oxford Button-Down Shirt",
    brand: "UrbanLoom",
    category: "shirt",
    color: "Sky Blue",
    fitType: "slim",
    image: "/garments/shirt-blue.svg",
    views: {
      front: "/garments/shirt-blue.svg",
      left: "/garments/shirt-blue-side.svg",
      right: "/garments/shirt-blue-side.svg",
      back: "/garments/shirt-blue-back.svg",
    },
    chartId: "urbanloom-shirts",
    description: "Tailored button-down collar shirt with front, side & back demo views.",
  },
  {
    id: "FC-DRESS-003",
    name: "A-Line Midi Dress",
    brand: "Aurelia Studio",
    category: "dress",
    color: "Burgundy",
    fitType: "regular",
    image: "/garments/dress-burgundy.svg",
    views: {
      front: "/garments/dress-burgundy.svg",
      back: "/garments/dress-burgundy-back.svg",
    },
    chartId: "aurelia-dresses",
    description: "Structured bodice with flared A-line skirt (front & back views).",
  },
  {
    id: "FC-PANTS-004",
    name: "Tapered Chino Trousers",
    brand: "NordTrail",
    category: "pants",
    color: "Charcoal Slate",
    fitType: "regular",
    image: "/garments/pants-slate.svg",
    views: {
      front: "/garments/pants-slate.svg",
      back: "/garments/pants-slate-back.svg",
    },
    chartId: "nordtrail-bottoms",
    description: "Mid-rise tapered cotton chinos (front & back views).",
  },
  {
    id: "FC-JKT-005",
    name: "Zip Bomber Jacket",
    brand: "MetroCraft",
    category: "jacket",
    color: "Olive Green",
    fitType: "relaxed",
    image: "/garments/jacket-olive.svg",
    views: {
      front: "/garments/jacket-olive.svg",
      back: "/garments/jacket-olive-back.svg",
    },
    chartId: "metrocraft-jackets",
    description: "Lightweight ribbed-cuff zip bomber jacket (front & back views).",
  },
];

export const DEFAULT_SIZE_CHARTS = [
  {
    id: "fitcheck-basics-tops",
    brand: "FitCheck Basics",
    productId: "FC-TSH-001",
    name: "FitCheck Basics — Unisex T-Shirts",
    category: "tshirt",
    unit: "cm",
    sizes: {
      XS: { chest: [81, 86], waist: [66, 71], hip: [82, 88], shoulder: [40, 42] },
      S: { chest: [87, 94], waist: [72, 79], hip: [89, 95], shoulder: [42, 44] },
      M: { chest: [95, 102], waist: [80, 87], hip: [96, 102], shoulder: [44, 46] },
      L: { chest: [103, 110], waist: [88, 95], hip: [103, 110], shoulder: [46, 48] },
      XL: { chest: [111, 119], waist: [96, 104], hip: [111, 118], shoulder: [48, 50] },
      XXL: { chest: [120, 129], waist: [105, 114], hip: [119, 127], shoulder: [50, 53] },
    },
  },
  {
    id: "urbanloom-shirts",
    brand: "UrbanLoom",
    productId: "FC-SHIRT-002",
    name: "UrbanLoom — Slim Fit Shirts",
    category: "shirt",
    unit: "cm",
    sizes: {
      XS: { chest: [83, 88], waist: [68, 73], shoulder: [41, 42.5] },
      S: { chest: [89, 95], waist: [74, 80], shoulder: [42.5, 44.5] },
      M: { chest: [96, 102], waist: [81, 87], shoulder: [44.5, 46.5] },
      L: { chest: [103, 109], waist: [88, 94], shoulder: [46.5, 48.5] },
      XL: { chest: [110, 117], waist: [95, 102], shoulder: [48.5, 50.5] },
      XXL: { chest: [118, 126], waist: [103, 111], shoulder: [50.5, 52.5] },
    },
  },
  {
    id: "aurelia-dresses",
    brand: "Aurelia Studio",
    productId: "FC-DRESS-003",
    name: "Aurelia Studio — Midi Dresses",
    category: "dress",
    unit: "cm",
    sizes: {
      XS: { chest: [78, 83], waist: [60, 65], hip: [85, 90], shoulder: [36, 37.5] },
      S: { chest: [84, 89], waist: [66, 71], hip: [91, 96], shoulder: [37.5, 39] },
      M: { chest: [90, 96], waist: [72, 78], hip: [97, 103], shoulder: [39, 41] },
      L: { chest: [97, 104], waist: [79, 86], hip: [104, 111], shoulder: [41, 43] },
      XL: { chest: [105, 113], waist: [87, 95], hip: [112, 120], shoulder: [43, 45] },
      XXL: { chest: [114, 123], waist: [96, 105], hip: [121, 130], shoulder: [45, 47] },
    },
  },
  {
    id: "nordtrail-bottoms",
    brand: "NordTrail",
    productId: "FC-PANTS-004",
    name: "NordTrail — Tapered Trousers",
    category: "pants",
    unit: "cm",
    sizes: {
      XS: { waist: [66, 71], hip: [84, 89] },
      S: { waist: [72, 77], hip: [90, 95] },
      M: { waist: [78, 84], hip: [96, 102] },
      L: { waist: [85, 92], hip: [103, 110] },
      XL: { waist: [93, 101], hip: [111, 119] },
      XXL: { waist: [102, 111], hip: [120, 129] },
    },
  },
  {
    id: "metrocraft-jackets",
    brand: "MetroCraft",
    productId: "FC-JKT-005",
    name: "MetroCraft — Outerwear Jackets",
    category: "jacket",
    unit: "cm",
    sizes: {
      XS: { chest: [84, 90], waist: [70, 76], shoulder: [42, 44] },
      S: { chest: [91, 98], waist: [77, 84], shoulder: [44, 46] },
      M: { chest: [99, 106], waist: [85, 92], shoulder: [46, 48.5] },
      L: { chest: [107, 115], waist: [93, 101], shoulder: [48.5, 51] },
      XL: { chest: [116, 124], waist: [102, 110], shoulder: [51, 53.5] },
      XXL: { chest: [125, 134], waist: [111, 120], shoulder: [53.5, 56] },
    },
  },
];

/**
 * Resolve catalog items from backend while preserving bundled original t-shirt asset.
 */
export function mergeCatalogWithBundledAssets(remoteProducts) {
  if (!Array.isArray(remoteProducts) || remoteProducts.length === 0) {
    return DEFAULT_CATALOG;
  }
  return remoteProducts.map((item) => {
    if (item.id === "FC-TSH-001") {
      return {
        ...item,
        image: originalTshirtImg,
        views: { front: originalTshirtImg },
      };
    }
    return item;
  });
}
