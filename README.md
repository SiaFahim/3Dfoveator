# 3Dfoveator

**Live HTTPS Demo:** https://foveator-3d-866785255597.us-central1.run.app

Interactive **3D binocular stereo foveated vision** web laboratory built with WebGL2, Three.js, custom GLSL ES 3.00 post-processing shaders, self-hosted MediaPipe FaceLandmarker eye tracking, and 3D trans-saccadic perceptual scene memory.

## Capabilities

### 1. Real-Time 3D Environments & First-Person Observer
- **Redwood Forest Clearing & Mountain Stream**: sculpted mossy Pacific Northwest terrain, animated sunlit mountain stream, multi-tiered furrowed-bark coastal redwoods with alpha-cutout conifer boughs, Western Sword Ferns, wildflowers, rustic footbridge, distant misty mountain ridges, golden sunbeams, and high-DPI topographic trailhead sign.
- **Sunlit Kyoto Cedar Study & Zen Garden Veranda**: interior hinoki cedar and tatami study with backlit *washi shoji* screens, walnut scholar's desk with open illustrated botanical journal, celadon teacup, cast-iron *tetsubin*, miniature pine bonsai, raked *karesansui* gravel bed, granite *tōrō* lantern, bamboo grove, and autumn crimson Japanese maples with drifting petals.
- **Mediterranean Cliffside Harbor & Coastal Market**: terraced sunlit limestone promenade overlooking an animated turquoise Mediterranean bay, hand-lettered trattoria & ferry chalkboard, Amalfi citrus & olive crates, ochre stucco townhouses with blue shutters and cascading bougainvillea, moored wooden fishing boats, circling seabirds, and a cliffside lighthouse.
- **Twilight Neon Courtyard / Architectural Atrium**: multi-depth high-DPI typography signage (2.2 m, 6.5 m, 10.5 m, 18.0 m), rain-slicked basalt reflections, water channel, layered colonnade corridors, and warm/cool chromatic contrast.
- **Botanical Glasshouse Conservatory**: layered foliage and blooms spanning red–green ($L - M$) and blue–yellow ($S - \frac{L+M}{2}$) opponent axes across foreground, midground, and vaulted iron-and-glass arches.
- **Precision Optical Calibration Range**: metric depth stations at `1.0 m`, `3.0 m`, `8.0 m`, and `20.0 m` featuring Vernier hyperacuity bars, Siemens star, Landolt-C optotypes, rotating crown-glass dispersion prism, isoluminant opponent gratings, and ETDRS/Snellen chart.
- **Custom Asset Loader**: import `.glb` / `.gltf` 3D scenes or 360° equirectangular panoramas via file upload, drag-and-drop, or remote HTTPS URL routed through an SSRF-protected `/api/asset-proxy`.
- **Decoupled FPS Navigation & Gaze**: `WASD` / arrow keys to walk and strafe, `Shift` sprint, `Q`/`E` crouch/elevate, mouse-drag or Pointer-Lock look to rotate head POV while pointer hover or webcam eye tracking shifts the fovea independently across the 3D field of view.

### 2. Binocular Stereo Vision, Vergence & Lens Accommodation
- Physically offset virtual **Left & Right eyes** with tunable Interpupillary Distance (**IPD 55–75 mm**, default `63 mm`).
- Live **3D gaze raycasting** into scene geometry with smooth diopter-space **crystalline lens accommodation** (`180–250 ms`, tunable pupil aperture `2–8 mm`) and asymmetric off-axis **binocular vergence** (zero retinal disparity at fixation; natural crossed foreground / uncrossed background disparity).
- View modes: **Binocular Fused**, **Dual-Eye Stereo Split** (`Parallel` / `Cross-Eye` / `VR Lens`), **Dubois Anaglyph Stereo**, **3D Memory & Acuity Map**, **Split Compare**, and **Raw Unprocessed (`Hold Space`)**.

### 3. Biologically Grounded Retinal Foveation & Dual Curvature
- **7-level linear-light separable 9-tap Gaussian pyramid per eye** (`RGBA16F` with automatic `RGBA8` fallback) and clamped Catmull-Rom cubic trilinear sampling.
- Cortical magnification spatial acuity falloff $M(e) = M_0 / (1 + e / E_2)$ (default $E_2 = 2.3^\circ$, tunable FOV `35°–90°`).
- D65-normalized Hunt–Pointer–Estevez **LMS opponent cone pathways** (steep red–green falloff, gradual blue–yellow persistence), far-peripheral scotopic **Purkinje rod shift (~498 nm)**, and **world-locked Bouma's Law** radial peripheral crowding.
- **Dual Individually Toggleable Screen Curvature** animated smoothly through flat via signed curvature while keeping foveal gaze 1:1 locked:
  - **Concave Dome (`C`)**: `asinh` wrap-around concave cup projection.
  - **Retinal / V1 Map (`V`)**: cortical barrel projection magnifying the fovea and compressing peripheral arc length.
- Live tabular-nums telemetry: **Bandwidth Saved (`%`)**, **Focus (`m`)**, **Vergence (`°`)**, **IPD (`mm`)**, **Memory Coverage (`%`)**, and **FPS**.

### 4. Perceptual 3D Scene Memory (`M`)
- Trans-saccadic 3D memory with revisit consolidation, temporal forgetting, and explicit `Reset (R)` control.
- **3D World-Anchored Mode**: stores 3D world positions, surface normals, view vectors, and inspection distances reprojected into both eyes with automatic depth occlusion, surface-angle, and viewing-angle validation.
- **POV-Locked Strict Mode**: decays remembered acuity proportionally when the observer moves or turns.

### 5. HD Webcam Eye-Gaze Tracking & Dual Calibration
- Self-hosted MediaPipe `FaceLandmarker` WASM runtime and `face_landmarker.task` (`/mediapipe/`) requesting `1280×720` HD capture.
- Roll- and eyelid-droop-invariant binocular canthal iris vectors, inter-eye asymmetry, 3D head pose, face scale, neural eye-look blendshapes, **One-Euro velocity-adaptive filtering**, blink hold suppression, and single-frame spike guard.
- **Closed-Loop 3-Pass Calibration**: MAD outlier trimming, Z-score standardization, LOTO-CV dual-axis Ridge Regression, auto-validated Gaussian RBF residual layer, 5 held-out cyan verification targets with spatial error vectors, and 6-point adaptive refinement retaining the strictly best verified model.
- **Free-Flow `Pointer + Gaze` Co-Calibration (`T`)**: velocity-gated, blink-free 24-zone spatial coverage HUD directly over the live 3D scene that seamlessly seeds the 3-pass verifier.

## Local Development

```bash
npm install
npm run dev
```

## Testing & Production Build

```bash
npm run typecheck
npm test
npm run build
npm start
```
