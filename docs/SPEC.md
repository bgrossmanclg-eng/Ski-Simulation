# Ski Line Simulator: build spec for Claude Code

Build a website where I draw a line down a real 3D mountain and watch a skier descend it, with live speed, energy and g-forces. It should be fun first, and good enough to teach calculus and physics with.

## 0. Start here

1. Read this whole file. Save it as `docs/SPEC.md`.
2. Create `CLAUDE.md` from Section 11.
3. Build **Phase 1 only** (Section 9). Stop and show me before starting Phase 2.

**Working with me:** I teach math, studied physics for a long time, and am fairly new to coding tools. Go deep on physics. For setup, give exact commands to paste, one at a time, with a sentence on why. If you work on a branch, tell me when there is a pull request to merge and what to do afterward.

## 1. The experience

1. The page opens on a snowy 3D mountain. Drag to orbit, scroll to zoom.
2. Press **Draw** and click points down the mountain. A smooth line drapes over the terrain, colored by slope.
3. Press **Drop in**. A skier follows the line while speed, energy and g-force update.
4. Scrub along the run afterward. The skier, the graphs and the map stay in sync.
5. Change snow or ski style, run it again and compare the two runs.

**The first 30 seconds matter most.** Load a good example line so that pressing one button does something great.

## 2. Technology

- TypeScript, Vite, Three.js, Vitest. A static site with no backend, accounts or API keys.
- Host on GitHub Pages.
- Physics is a pure module with no Three.js or browser imports. It takes a terrain, path and settings, and returns a list of samples.
- Run the full simulation before playback, then animate the result. Frame rate must never change the physics.
- Target 60 fps on a typical laptop, with a usable phone view.

```text
ski-line/
  CLAUDE.md
  docs/SPEC.md
  tools/bake_terrain.py       # run rarely, on my Mac
  public/terrain/<id>/{height.bin,meta.json}
  src/terrain/                # loading, interpolation, normals
  src/physics/                # path, forces, integrator, energy
  src/view/                   # scene, skier, camera
  src/ui/                     # controls, HUD, graphs, lessons
  tests/
```

## 3. Terrain

### Phase 1 mountains are formulas

Build these first, because their exact answers test everything else:

- An inclined plane
- A smooth bowl
- A rolling hill with a crest
- A pretty "demo mountain" made from a sum of smooth bumps

All implement one interface:

```ts
interface Terrain {
  height(x: number, y: number): number;              // meters
  gradient(x: number, y: number): [number, number];  // dimensionless
  hessian(x: number, y: number): [number, number, number]; // zxx, zxy, zyy
  bounds: { xmin: number; xmax: number; ymin: number; ymax: number };
}
```

Axes: x east, y north, z up, in **meters**. Convert to Three.js axes only in `src/view`.

### Phase 2 uses real mountains

Bake each area once with a script and ship the file, so the site needs no live map service. Start with Quandary Peak and Breckenridge's Peak 8, roughly 5 km square each.

**Source: AWS Terrain Tiles**, in Terrarium PNG format:

- URL: `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`
- Decode: `elevation = R*256 + G + B/256 - 32768` meters
- Use zoom 14. Near Breckenridge that is about 7.4 m per pixel; zoom 15 is about 3.7 m but may only be interpolated detail.
- Show the attribution the dataset requires. Read its current attribution page.

If detail is poor, try the USGS 3DEP elevation service (`elevation.nationalmap.gov`, `3DEPElevation/ImageServer/exportImage`). Check its current documentation first.

**The bug to avoid: Web Mercator distances are not real distances.** At latitude 39.4° they are stretched by about 1.29. Multiply horizontal distances by cos(latitude). Skip this and a true 35° slope shows up as about 28°, and every speed is wrong.

**Smoothing.** g-forces depend on curvature, a second derivative, so raw elevation noise becomes fake bumps. Interpolate with a bicubic B-spline, which has continuous second derivatives. Smooth the data lightly at first (about a 10 m Gaussian) and save the amount in `meta.json`.

**Validate:** compare the baked Quandary summit with its published elevation (14,265 ft, about 4,348 m) and explain any difference over 15 m. Compare three slope angles with a trusted topo map. Look up each area's coordinates; don't guess them.

## 4. The path

1. Clicks give points (x, y).
2. Fit a smooth curve with continuous second derivatives (a natural cubic spline).
3. Lift it onto the terrain: z = h(x, y).
4. Resample by **3D arc length** s about every 1 m.
5. At each s compute the unit tangent **T** and curvature vector **K** = d**T**/ds.

Allow short uphill parts. The skier may run out of speed and stop there; say so clearly instead of failing.

## 5. Physics

The skier is a point mass that stays on the drawn line.

| Symbol | Meaning | Default |
|---|---|---|
| m | skier and gear | 80 kg |
| g | gravity | 9.81 m/s² |
| μ | snow friction | 0.05 |
| CdA | drag area | 0.6 m² |
| ρ | air density | from altitude |

Let **g** = (0, 0, −g) and let **n** be the terrain's upward unit normal.

**Force from the snow, perpendicular to travel**

```text
g_perp = g - (g·T)T
R      = m (v² K - g_perp)
N      = R · n
```

**Along the path**

```text
m dv/dt = m (g·T) - μ|R| - ½ ρ CdA v² - F_brake
ds/dt   = v
```

- Using |**R**| for friction, not just N, treats a carved turn as loading the edges. This is a modeling choice. Put it in the "Model" panel.
- **Load factor** (the g-force shown) = |**R**| / (m g). It is cos θ on a steady straight slope and 1 on flat ground.
- **Air:** N ≤ 0 means the skier would leave the snow. Phase 1 marks that spot and keeps the skier on the line. Phase 4 adds real jumps.
- Air density: `ρ = p / (287.05 T)` with standard-atmosphere pressure and temperature at that altitude. It is roughly 0.85 kg/m³ at 3,500 m.

### Ski styles

A straight line with no braking gets absurdly fast, so speed control is part of the model.

- **Straight-line:** F_brake = 0.
- **Controlled** (default): brake toward a chosen speed, up to a maximum braking deceleration (start at 3 m/s²). Braking can only slow the skier.
- **Racer:** straight-line with CdA = 0.3 and μ = 0.03.

### Snow presets

| Preset | μ |
|---|---|
| Fast groomer | 0.03 |
| Packed powder | 0.05 |
| Soft snow | 0.08 |
| Wet and heavy | 0.12 |

These are illustrative values for a simple model. Published ski friction is roughly 0.03 to 0.14 depending on snow, and measured skier drag areas are roughly 0.3 to 0.95 m². Let me edit every number, and call them estimates in the interface.

### Integration

Use RK4 with a fixed step of 0.01 s or smaller. Start at 0.5 m/s. Handle v → 0 cleanly: stop if the slope can't overcome friction, and never let friction push the skier backward.

### Energy

Track kinetic energy, potential energy, and heat lost to friction, drag and braking. **The total must stay constant.** Show this in the interface, because it is both a teaching feature and a live correctness check.

## 6. Physics tests

Write these before the 3D view. Use m = 80, g = 9.81. Tolerance is 0.5% unless noted.

| Test | Setup | Expected |
|---|---|---|
| Energy only | No friction or drag, start at rest, drop 100 m, any path shape | 44.29 m/s |
| Friction | 30° plane, μ = 0.05, no drag, 200 m along the slope from rest | a = 4.480 m/s², v = 42.33 m/s |
| Drag | Same, with ρ = 0.86, CdA = 0.6 | 31.73 m/s |
| Terminal speed | Same, very long slope | 37.27 m/s |
| Bowl bottom | 15 m/s, radius 50 m, level at the bottom | load factor 1.459 |
| Crest | Radius 40 m | N reaches 0 at 19.81 m/s |
| Flat turn | 15 m/s, radius 25 m | load factor 1.357 |
| Energy balance | Demo mountain, everything on | total drifts less than 0.1% |
| Step size | Halve the time step | final speed changes less than 0.1% |
| Real scale | Synthetic 35° slope passed through the Mercator pipeline at 39.4° | reads 35° ± 0.5° |

The tests that begin "from rest" start at v = 0. The minimum starting speed is for the interface only.

## 7. Interface

**Look:** early light on snow, long blue shadows, crisp and quiet. The mountain fills the screen and controls float at the edges. Avoid a generic dashboard look.

- **Main readout:** large speed, then slope angle, load factor and elevation. Toggle mph/ft and SI.
- **Graphs:** speed, elevation and load factor, against time or distance. One shared cursor.
- **Energy bar:** one bar of constant length whose colors shift from potential to kinetic to heat.
- **Slope colors:** under 25°, 25–30°, 30–35°, 35–40°, over 40°. Include a legend and don't rely on color alone.
- **Cameras:** orbit, chase, side view.
- **Share:** put the line and settings in the URL. No server needed.
- **Controls:** draw, undo, clear, drop in, pause, scrub, playback speed.
- Support keyboard use and reduced motion.

**Safety note, always reachable and shown once on real mountains:**

> This is a physics toy. It doesn't know about avalanches, cliffs, rocks, trees or snow conditions. Don't use it to plan a real run.

Never label a line safe, skiable or recommended.

## 8. Class mode

A toggle that adds a side panel with short interactive activities:

1. **Slope is a derivative.** Show elevation against horizontal distance, with a moving tangent line and its angle.
2. **Speed to distance.** Shade the area under the speed-time graph and compare it with distance traveled.
3. **Mean Value Theorem.** Draw the average speed as a line and mark every moment the skier hits it.
4. **Where is it steepest?** Predict it from the elevation graph, then reveal the derivative.
5. **Energy.** Predict bottom speed without friction, then turn friction and drag on.
6. **Extension: the gradient.** Show the steepest-descent arrow and the slope in the chosen direction.

Each activity has one question, a place to predict, and a reveal. Keep text brief. Include CSV export of a run so students can work with the data.

In activity 1, elevation is a function of **horizontal** distance along the path. Using arc length gives sin θ instead of tan θ. Label the axis carefully.

## 9. Phases

### Phase 1: correct physics, simple mountain

Formula terrains, drawing, simulation, playback, speed readout, speed graph.

**Done when:** all Section 6 tests pass except Real scale; I can draw a line and watch the run; the example works in one click.

### Phase 2: real mountains

Bake script, two real areas, slope colors, attribution, safety note.

**Done when:** the Real scale test and the elevation checks pass, and the first load is under 5 MB per mountain.

### Phase 3: make it beautiful and shareable

Lighting, snow, skier model and tracks, cameras, energy bar, compare runs, share links, GitHub Pages.

**Done when:** it looks good enough to put in my portfolio, a shared link recreates the exact run, and it works on a phone.

### Phase 4: class mode and air

The six activities, CSV export, projectile jumps with landing impact.

**Done when:** I can run one activity on a projector without explaining the interface first.

### Not planned

User accounts, multiplayer, live snow or avalanche data, GPS navigation, VR.

## 10. Honest limits

Put these in a "Model" panel in the app:

- The skier is a point on a fixed line. There's no balance, technique or falling.
- Snow is uniform. There's no depth, ice or bumps.
- Turns come only from the shape of the line you draw.
- Terrain is smoothed, so small cliffs and rollovers disappear.

## 11. `CLAUDE.md`

```markdown
# Ski Line Simulator
Static TypeScript site: draw a line on a 3D mountain, simulate the descent.
Full spec: docs/SPEC.md.

- Build only the current phase. Stop for review at the end of each phase.
- Physics lives in src/physics and never imports Three.js or browser APIs.
- SI units everywhere inside. Convert only for display.
- Never loosen a physics test to make it pass. Find the error.
- Web Mercator distances must be multiplied by cos(latitude).
- Any physics change: run all tests and check the energy balance.
- Any visual change: look at a screenshot before calling it done.
- Never describe a line as safe or recommended.
- The owner knows physics well and is new to coding: give exact commands.
```

## 12. First prompt to paste

> Read the spec file in this folder completely. Set up the project and build Phase 1 only. Write the physics module and the Section 6 tests first and show me the results before starting the 3D view. If you think any equation or expected value in the spec is wrong, stop and show me your derivation instead of changing the test.
