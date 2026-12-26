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
