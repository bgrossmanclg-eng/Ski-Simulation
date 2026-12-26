# Ski Line Simulator

Draw a line down a 3D mountain and watch a skier descend it. The full plan is in [docs/SPEC.md](docs/SPEC.md).

**Status:** Phase 1 is complete. Real mountains (Phase 2) are next.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer. In this folder, first download the libraries it uses (once):

```bash
npm install
```

Then start it, and open the address it prints:

```bash
npm run dev
```

## Run the tests

```bash
npm test
```

The table it prints compares the simulator with the expected values in Section 6 of the spec.

## Where things are

- `src/terrain`: the mountains, as formulas with exact derivatives
- `src/physics`: the line, the forces, the integrator and the energy accounting
- `src/view`: the 3D scene and the skier
- `src/ui`: the graph, playback and units
- `src/main.ts`: connects the controls to everything else
- `tests/section6.test.ts`: the spec's physics tests
