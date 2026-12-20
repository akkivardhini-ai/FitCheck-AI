# FitCheck AI — Models, Datasets & Hardware Evaluation

This document evaluates open-source pretrained models and datasets for **FitCheck AI** so the prototype avoids training from scratch, avoids paid APIs (such as AnyWear), and makes commercially sound licensing choices for e-commerce SDK deployment.

---

## 1. Local Hardware Measured in This Environment

- **CPU:** AMD Ryzen 7 5825U with Radeon Graphics (16 logical processors)
- **GPU:** Integrated Radeon Graphics (**no NVIDIA CUDA GPU detected**)
- **RAM:** 14.9 GB total (~3.8 GB free during inspection)
- **OS / Runtime:** Windows x64, Node.js v26.15.0, npm 11.21.3
- **Python:** Not accessible on `PATH` inside the sandboxed environment

**Practical implication:** Diffusion-based virtual try-on models require a dedicated NVIDIA GPU (8–18+ GB VRAM) or a remote GPU inference server. They cannot run interactively on this CPU-only laptop. The browser runs real-time **MediaPipe Pose Landmarker** + **MediaPipe Image Segmenter** locally (no user photos leave the device), while realistic diffusion VTON connects via the pluggable backend adapter (`src/server/providers/vtonAdapter.js`).

---

## 2. Virtual Try-On Models Evaluated

| Model | License | Commercial Use? | VRAM Requirement | Strengths / Notes |
| --- | --- | --- | --- | --- |
| **FASHN VTON v1.5** | Apache-2.0 | Yes | ~8 GB VRAM (`bfloat16`) | Pixel-space MMDiT (~2 GB weights), maskless/segmentation-free, supports model-worn and flat-lay garments. Best open-source commercial candidate. |
| **Leffa** | MIT | Yes | 12–16 GB VRAM | Unified flow-field attention for virtual try-on and pose transfer. Verify auxiliary preprocessors (DensePose/SCHP) separately for strict commercial compliance. |
| **CatVTON** | CC BY-NC-SA 4.0 | No (research only) | < 8 GB VRAM | Lightweight concatenation architecture, good 1024×768 quality on low VRAM, but **cannot** be used commercially without a separate license. |
| **OOTDiffusion** | CC BY-NC-SA 4.0 | No (research only) | 12–16 GB+ VRAM | Supports upper-body and full-body checkpoints; restricted to non-commercial research. |
| **IDM-VTON** | CC BY-NC-SA 4.0 | No (research only) | 16–18 GB+ VRAM | Strong photorealism and texture preservation; high VRAM and non-commercial license. |

### Recommended Choice

- **Prototype / local real-time (this laptop):** Client-side **MediaPipe Pose Landmarker (Apache-2.0)** + **MediaPipe Image Segmenter (Apache-2.0)** + **MLS/triangle-mesh garment warping with lighting & occlusion shading**. Clearly labeled in UI as **Real-Time Preview** — not diffusion-grade VTON.
- **Photorealistic VTON (when a GPU server is available):** Self-host **FASHN VTON v1.5 (Apache-2.0)** (smallest commercial-friendly VRAM footprint at ~8 GB) or **Leffa (MIT)** behind a FastAPI microservice, then point `VTON_PROVIDER_URL` on the Express backend to that server.
- **Paid APIs (AnyWear):** Disabled. Existing outbound calls to `api.anywear.studio` have been replaced with a safe, opt-in open-source provider adapter.

---

## 3. Pretrained Browser Models Used Directly (Zero Downloads in Repo)

Loaded on demand from Google/jsDelivr CDNs (Apache-2.0 licensed MediaPipe Tasks Vision):

1. **Pose Landmarker (`pose_landmarker_full` / fallback `pose_landmarker_lite`)**
   - Detects 33 2D landmarks + 33 metric 3D `worldLandmarks` (shoulders, elbows, wrists, hips, knees, ankles, torso, face orientation).
   - Runs locally in WebAssembly/WebGL on the user's browser; video frames never leave the device.
2. **Image Segmenter (`selfie_segmenter` / `selfie_multiclass_256x256`)**
   - Separates person silhouette (and hair/body/clothes classes when multiclass succeeds) for cleaner garment clipping and arm/hand occlusion hints.
   - Falls back gracefully to pose-only rendering if segmentation fails to load offline or on constrained GPUs.

---

## 4. Dataset Evaluation

| Dataset | Best Used For | Categories | Resolution | Commercial License? | Notes |
| --- | --- | --- | --- | --- | --- |
| **VITON-HD** | Upper-body VTON evaluation & benchmarking | Tops (paired frontal) | 1024×768 | No (non-commercial research only) | Based on Zalando images. Do not redistribute or train commercial models directly on it. |
| **Dress Code** | Multi-category VTON (upper, lower, dresses) | Upper, Lower, Dresses (50k+ pairs) | 1024×768 | No (academic request only; private companies excluded) | Supplies keypoints, label maps, and DensePose. Requires institutional email & signed agreement. |
| **DeepFashion** | Attribute tagging, garment retrieval, pose transfer | Broad fashion | Varies | No (non-commercial research) | Foundational dataset from MMLab; check specific subset agreements. |
| **COCO / COCO WholeBody** | Human pose estimation & segmentation pretraining | Whole-body (133 keypoints: body, face, hands, feet) | Varies | Research / CC terms (verify per-image licenses) | Basis for DWPose/RTMPose used as preprocessors by FASHN VTON and Leffa. |

### Which datasets are needed for each FitCheck AI task?

- **Human pose estimation:** Already covered by pretrained MediaPipe Pose Landmarker (no dataset download required).
- **Body & clothing segmentation:** Covered by pretrained MediaPipe Image Segmenter (client-side) or SCHP/DensePose (inside GPU VTON servers).
- **Garment understanding / categorization:** Uses explicit e-commerce SDK metadata (`category: 'tshirt' | 'shirt' | 'dress' | 'pants' | 'jacket'`) rather than retraining a classifier.
- **Virtual try-on generation:** Do **not** download VITON-HD or Dress Code unless conducting academic research. Use pretrained **FASHN VTON v1.5** (~2 GB weights) on a GPU host.

---

## 5. Multi-View (Front / Left / Right / Back) Limitations

True 360-degree photorealistic garment try-on requires **either**:
- Multi-view product images (`front`, `left`, `right`, `back`) supplied by the brand/e-commerce platform, **or**
- A 3D garment mesh / multi-view diffusion synthesis model (e.g., running on a GPU server).

In this prototype:
- FitCheck AI **tracks real-time body yaw/orientation** from MediaPipe 3D `worldLandmarks` and detects whether the user is facing **Front**, **Left Side**, **Right Side**, or **Back**.
- If a product provides dedicated view images (`views: { front, left, right, back }`), the fitting room automatically switches to the matching garment view.
- If only a single front image is available (common on e-commerce listings), FitCheck AI **explicitly warns the user** and disables fake 360° spinning while allowing real-time pose-responsive perspective foreshortening.

---

## 6. Storage & Download Guidance

No large datasets or diffusion checkpoints are downloaded into this repository. When deploying a self-hosted GPU inference server:

1. Provision a machine with an NVIDIA GPU (RTX 3060 12 GB / RTX 4070 / L4 / A10G or better) and ≥ 25 GB free disk space.
2. Install **FASHN VTON v1.5** from `https://github.com/fashn-AI/fashn-vton-1.5` (~2 GB weights + Python/PyTorch/CUDA dependencies).
3. Expose an HTTP endpoint accepting `{ personImage, garmentImage, category, view }` and returning `{ resultImage, provider, elapsedMs }`.
4. Configure the Express server environment variables **locally** (never commit secrets or expose them in the frontend):
   - `VTON_PROVIDER_TYPE=fashn-vton` (or `leffa`)
   - `VTON_PROVIDER_URL=http://localhost:8000/tryon`
5. In the UI, the user must explicitly check the privacy consent box before any photograph is sent to the configured server.
