import { useRef, useState } from "react";
import { GARMENT_CATEGORIES } from "../data/catalog";

export default function ClothingPanel({
  products,
  selectedProduct,
  onSelectProduct,
  onUploadGarment,
  activeView,
}) {
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [uploadCategory, setUploadCategory] = useState("tshirt");
  const [uploadError, setUploadError] = useState("");
  const fileInputRef = useRef(null);

  const filteredProducts =
    categoryFilter === "all"
      ? products
      : products.filter((p) => p.category === categoryFilter);

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setUploadError("Please select a valid PNG, JPG, WebP, or SVG image.");
      return;
    }
    setUploadError("");
    onUploadGarment(file, uploadCategory);
    event.target.value = "";
  };

  const selectedViewCount = selectedProduct?.views
    ? Object.keys(selectedProduct.views).length
    : 1;

  return (
    <aside className="fc-panel fc-clothing-panel" aria-label="Clothing selector">
      <div className="fc-panel-header">
        <h3>Garments</h3>
        <span className="fc-badge-subtle">{products.length} items</span>
      </div>

      <div className="fc-category-chips" role="tablist" aria-label="Garment categories">
        {GARMENT_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={categoryFilter === cat.id}
            className={`fc-chip ${categoryFilter === cat.id ? "is-active" : ""}`}
            onClick={() => setCategoryFilter(cat.id)}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="fc-garment-list">
        {filteredProducts.map((item) => {
          const active = selectedProduct?.id === item.id;
          const viewCount = item.views ? Object.keys(item.views).length : 1;
          return (
            <button
              key={item.id}
              type="button"
              className={`fc-garment-card ${active ? "is-active" : ""}`}
              onClick={() => onSelectProduct(item)}
            >
              <div className="fc-garment-thumb">
                <img src={item.image} alt={item.name} />
              </div>
              <div className="fc-garment-meta">
                <span className="fc-garment-name">{item.name}</span>
                <span className="fc-garment-sub">
                  {item.brand} · {item.category}
                </span>
                <span className="fc-garment-views">
                  {viewCount} {viewCount === 1 ? "view" : "views"}
                </span>
              </div>
            </button>
          );
        })}
        {filteredProducts.length === 0 && (
          <p className="fc-muted-note">No items in this category yet.</p>
        )}
      </div>

      {selectedProduct && (
        <div className="fc-selected-summary">
          <div className="fc-selected-row">
            <img
              src={selectedProduct.views?.[activeView] || selectedProduct.image}
              alt={selectedProduct.name}
              className="fc-selected-preview"
            />
            <div>
              <div className="fc-selected-title">{selectedProduct.name}</div>
              <div className="fc-selected-detail">
                SKU: <code>{selectedProduct.id}</code>
              </div>
              <div className="fc-selected-detail">
                Views: {Object.keys(selectedProduct.views || { front: true }).join(", ")} (
                {selectedViewCount})
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="fc-upload-box">
        <h4>Upload Your Own Garment</h4>
        <p className="fc-muted-note">
          Flat-lay or transparent PNG works best. Processed locally in your browser.
        </p>
        <div className="fc-upload-controls">
          <select
            value={uploadCategory}
            onChange={(e) => setUploadCategory(e.target.value)}
            aria-label="Uploaded garment category"
            className="fc-select"
          >
            <option value="tshirt">T-Shirt</option>
            <option value="shirt">Shirt</option>
            <option value="dress">Dress</option>
            <option value="pants">Pants</option>
            <option value="jacket">Jacket</option>
          </select>
          <button
            type="button"
            className="fc-btn fc-btn-secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            Upload Image
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            hidden
          />
        </div>
        {uploadError && <p className="fc-error-text">{uploadError}</p>}
      </div>
    </aside>
  );
}
