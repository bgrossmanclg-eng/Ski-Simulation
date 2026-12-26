# Ski Line Simulator

Draw a line down a 3D mountain and watch a skier descend it. The full plan is in [docs/SPEC.md](docs/SPEC.md).

**Status:** Phase 1 in progress. The physics is built and tested; the 3D view is next.

## Run the tests

You need [Node.js](https://nodejs.org) 22 or newer. In this folder:

```bash
npm install
```

```bash
npm test
```

The table it prints compares the simulator with the expected values in Section 6 of the spec.

## Where things are

- `src/terrain`: the mountains, as formulas with exact derivatives
- `src/physics`: the line, the forces, the integrator and the energy accounting
- `tests/section6.test.ts`: the spec's physics tests
