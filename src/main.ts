import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-600.css';
import './style.css';
import { buildPath, MIN_CLICK_SPACING, PathError, type SkiPath } from './physics/path.ts';
import { DEFAULT_BRAKING, DEFAULT_SETTINGS, SNOW, STYLES, type Settings } from './physics/settings.ts';
import { simulatePath, type Run } from './physics/simulate.ts';
import type { Vec3 } from './physics/vec3.ts';
import { MOUNTAINS } from './terrain/catalog.ts';
import { SpeedGraph } from './ui/graph.ts';
import { frameAt, type Frame } from './ui/playback.ts';
import { formatLength, formatSpeed, UNITS, type Units } from './ui/units.ts';
import { MountainView } from './view/scene.ts';

type Click = [number, number];

const $ = <T extends Element = HTMLButtonElement>(id: string) => document.getElementById(id) as unknown as T;
const canvas = $<HTMLCanvasElement>('scene');
const selects = {
  mountain: $<HTMLSelectElement>('mountain'),
  style: $<HTMLSelectElement>('style'),
  snow: $<HTMLSelectElement>('snow'),
  rate: $<HTMLSelectElement>('rate'),
};
const hold = $<HTMLInputElement>('hold');
const message = $<HTMLElement>('message');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const HINTS = {
  example: 'An example line is ready. Press Drop in, or press Draw to make your own.',
  draw: 'Click down the mountain to place points. Dragging still turns the view.',
  drawMore: 'Keep clicking to extend the line, or press Drop in.',
  ready: 'Your line is ready. Press Drop in.',
  empty: 'No line yet. Press Draw, then click down the mountain.',
};

// ---- State ----

let mountain = MOUNTAINS.demo;
let clicks: Click[] = mountain.example;
/** Earlier versions of the line, for Undo. */
let history: Click[][] = [];
let path: SkiPath | null = null;
let run: Run | null = null;
let time = 0;
let playing = false;
let drawing = false;
let units: Units = UNITS.us;
/** The snow to return to when leaving the Racer style. */
let snowBeforeRacer: string | null = null;
/** On a phone, settings step aside after a run until asked for. */
let showSetup = false;
/** Where the keyboard or mouse would place the next point. */
let cursor: Click | null = null;

let view: MountainView;
try {
  view = new MountainView(canvas, reducedMotion);
} catch (error) {
  for (const part of document.querySelectorAll<HTMLElement>('#setup, #readout, .controls')) part.hidden = true;
  message.textContent = 'This browser could not start 3D graphics (WebGL). Try another browser or turn on hardware acceleration.';
  throw error;
}
view.follow = !reducedMotion;
const graph = new SpeedGraph($<SVGSVGElement>('graph'), $<HTMLElement>('tip'), units, (t) => {
  playing = false;
  seek(t);
  showButtons();
});

// ---- Showing things ----

function say(text: string, problem = false): void {
  message.textContent = text;
  message.classList.toggle('problem', problem);
}

function showFrame(frame: Frame | null): void {
  $('speed').textContent = Math.round((frame?.speed ?? 0) * units.speed.perSI).toString();
  $('speed-unit').textContent = units.speed.label;
  const degrees = Math.round(Math.abs(frame?.slope ?? 0));
  const direction = degrees === 0 ? '' : frame!.slope > 0 ? ' down' : ' up';
  $('slope').textContent = frame ? `${degrees}°${direction}` : '–';
  $('load').textContent = run && frame ? `${frame.loadFactor.toFixed(2)} g` : '–';
  $('elevation').textContent = frame ? formatLength(frame.position[2], units) : '–';
  view.setSkier(frame);
}

/** The skier waiting at the top of a line that has not been run yet. */
function startFrame(p: SkiPath): Frame {
  const { position, tangent, normal } = p.at(0);
  return {
    time: 0, distance: 0, position, tangent, normal, snow: normal, speed: 0, loadFactor: 1, airborne: false,
    slope: (-Math.asin(tangent[2]) * 180) / Math.PI,
  };
}

/** During a run the button shows what the camera is doing; before one, what it will do. */
const followShown = () => (run ? view.isFollowing : view.follow);

function showButtons(): void {
  $('drop').disabled = path === null;
  $('drop').textContent = run ? 'Run again' : 'Drop in';
  $('play').hidden = $('rate-row').hidden = run === null;
  $('play').textContent = playing ? 'Pause' : 'Play';
  $('undo').disabled = history.length === 0;
  $('clear').disabled = clicks.length === 0;
  $('draw').setAttribute('aria-pressed', String(drawing));
  $('follow').setAttribute('aria-pressed', String(followShown()));
  $('units').textContent = units === UNITS.us ? 'Show m/s' : 'Show mph';
  $('hold-row').hidden = selects.style.value !== 'Controlled';
  const held = formatSpeed(Number(hold.value), units);
  $('hold-value').textContent = held;
  hold.setAttribute('aria-valuetext', held);
  document.body.classList.toggle('has-run', run !== null);
  document.body.classList.toggle('show-setup', showSetup);
  $('settings').setAttribute('aria-expanded', String(showSetup));
  canvas.classList.toggle('drawing', drawing);
}

function seek(t: number): void {
  if (!run) return;
  time = t;
  showFrame(frameAt(run, t));
  graph.setTime(t);
}

/** Forget the last run, because the line or the settings changed. */
function clearRun(): void {
  run = null;
  playing = false;
  time = 0;
  // The skier goes back to the top, so don't leave the camera staring at empty snow.
  if (view.isFollowing) view.showAll();
  view.setLine(path?.points.map((p) => p.position) ?? []);
  $<HTMLElement>('graph-box').hidden = true;
  graph.setRun(null, units);
  showFrame(path ? startFrame(path) : null);
  showButtons();
}

// ---- The line ----

/** Replace the line. A line that cannot be built is refused and explained, and nothing changes. */
function setClicks(next: Click[]): boolean {
  let built: SkiPath | null = null;
  if (next.length > 1) {
    try {
      built = buildPath(next, mountain.terrain);
    } catch (error) {
      if (!(error instanceof PathError)) throw error;
      say(error.message, true);
      return false;
    }
  }
  clicks = next;
  path = built;
  view.setDots(clicks);
  clearRun();
  return true;
}

function edit(next: Click[]): boolean {
  const before = clicks;
  if (!setClicks(next)) return false;
  history.push(before);
  showButtons();
  return true;
}

function hint(): string {
  if (drawing) return clicks.length < 2 ? HINTS.draw : HINTS.drawMore;
  if (clicks === mountain.example) return HINTS.example;
  return path ? HINTS.ready : HINTS.empty;
}

function place(spot: Click): void {
  const last = clicks.at(-1);
  if (last && Math.hypot(spot[0] - last[0], spot[1] - last[1]) < MIN_CLICK_SPACING) return;
  if (edit([...clicks, spot])) say(hint());
}

function setDrawing(on: boolean): void {
  drawing = on;
  if (on) {
    if (clicks === mountain.example) edit([]);
    else clearRun();
  }
  cursor = null;
  view.setCursor(null);
  showButtons();
  say(hint());
}

// ---- Running ----

function settings(): Settings {
  const style = selects.style.value as keyof typeof STYLES;
  return {
    ...DEFAULT_SETTINGS,
    ...STYLES[style],
    friction: SNOW[selects.snow.value as keyof typeof SNOW],
    braking: style === 'Controlled' ? { ...DEFAULT_BRAKING, targetSpeed: Number(hold.value) } : null,
  };
}

function dropIn(): void {
  if (!path) return;
  if (drawing) setDrawing(false);
  showSetup = false;
  run = simulatePath(path, settings());
  const air = run.air.map(({ start, end }): Vec3[] => [
    start.point.position,
    ...path!.points.filter((p) => p.s > start.point.s && p.s < end.point.s).map((p) => p.position),
    end.point.position,
  ]);
  view.setLine(path.points.map((p) => p.position), air);
  $<HTMLElement>('graph-box').hidden = false;
  graph.setRun(run, units);
  playing = true;
  seek(0);
  view.startFollowing();
  showButtons();
  say(describe(run));
}

function describe({ ending, samples, air, path: line }: Run): string {
  const last = samples.at(-1)!;
  const climbing = last.point.tangent[2] > 0;
  const parts: string[] = [];
  if (ending === 'finished') {
    parts.push(`This run covers ${formatLength(line.length, units)} in ${last.time.toFixed(1)} s.`);
  } else if (last.point.s < 2) {
    return climbing
      ? "This line starts uphill, so the skier can't get going. Start it heading down the mountain."
      : "The skier can't get going here. Start the line somewhere steeper.";
  } else if (ending === 'stopped') {
    const covered = `${formatLength(last.point.s, units)} of ${formatLength(line.length, units)}`;
    parts.push(
      climbing
        ? `The skier runs out of speed on the climb after ${covered}, and the run ends there.`
        : `The skier runs out of speed after ${covered}, where the slope can't overcome friction.`,
    );
  } else {
    parts.push('The skier is still moving after an hour, so the run ends there.');
  }
  if (air.length > 0) {
    const places = air.length === 1 ? 'at 1 place' : `at ${air.length} places`;
    parts.push(`They would leave the snow ${places}, marked in dark blue. For now, the skier stays on the line.`);
  }
  return parts.join(' ');
}

view.onTick = (dt) => {
  if (!playing || !run) return;
  const end = run.samples.at(-1)!.time;
  seek(Math.min(time + dt * Number(selects.rate.value), end));
  if (time >= end) {
    playing = false;
    showButtons();
  }
};

// ---- Controls ----

function fill(select: HTMLSelectElement, options: [value: string, label: string][], chosen: string): void {
  select.replaceChildren(...options.map(([value, label]) => new Option(label, value, false, value === chosen)));
}

function chooseMountain(id: string): void {
  mountain = MOUNTAINS[id];
  drawing = false;
  history = [];
  cursor = null;
  view.setCursor(null);
  view.setMountain(mountain);
  setClicks(mountain.example);
  say(hint());
}

fill(selects.mountain, Object.entries(MOUNTAINS).map(([id, m]) => [id, m.name]), 'demo');
fill(selects.style, Object.keys(STYLES).map((name) => [name, name]), 'Controlled');
fill(selects.snow, Object.entries(SNOW).map(([name, mu]) => [name, `${name} (μ ${mu})`]), 'Packed powder');
hold.value = String(DEFAULT_BRAKING.targetSpeed);

selects.mountain.addEventListener('change', () => chooseMountain(selects.mountain.value));
const settingsChanged = () => {
  clearRun();
  say(hint());
};
selects.style.addEventListener('change', () => {
  // The spec's Racer has fast skis: μ = 0.03, the same as a fast groomer. Put the snow back afterward.
  if (selects.style.value === 'Racer') {
    snowBeforeRacer = selects.snow.value;
    selects.snow.value = 'Fast groomer';
  } else if (snowBeforeRacer) {
    selects.snow.value = snowBeforeRacer;
    snowBeforeRacer = null;
  }
  settingsChanged();
});
selects.snow.addEventListener('change', () => {
  snowBeforeRacer = null;
  settingsChanged();
});
hold.addEventListener('input', settingsChanged);

$('drop').addEventListener('click', dropIn);
$('draw').addEventListener('click', (event) => {
  setDrawing(!drawing);
  // Pressed from the keyboard: go straight to the mountain, with the pointer showing.
  if (!drawing || event.detail !== 0) return;
  canvas.focus();
  cursor = clicks.at(-1) ?? mountain.example[0];
  view.setCursor(cursor);
  say('Use the arrow keys to move the ring and Enter to place a point. Hold Shift for bigger steps. Escape ends drawing.');
});
/** A button that disables itself would drop keyboard focus. */
function keepFocus(): void {
  if ((document.activeElement as HTMLButtonElement | null)?.disabled) $('draw').focus();
}
$('clear').addEventListener('click', () => {
  edit([]);
  say(hint());
  keepFocus();
});
$('undo').addEventListener('click', () => {
  const previous = history.pop();
  if (previous) setClicks(previous);
  say(hint());
  keepFocus();
});
function togglePlay(): void {
  if (!run) return;
  if (!playing && time >= run.samples.at(-1)!.time) seek(0);
  playing = !playing;
  showButtons();
}
$('play').addEventListener('click', togglePlay);
$('follow').addEventListener('click', () => {
  view.follow = !followShown();
  if (view.follow && run) view.startFollowing();
  else view.stopFollowing();
  showButtons();
});
$('settings').addEventListener('click', () => {
  showSetup = !showSetup;
  showButtons();
});
$('whole').addEventListener('click', () => {
  view.showAll();
  showButtons();
});
$('units').addEventListener('click', () => {
  units = units === UNITS.us ? UNITS.si : UNITS.us;
  graph.setRun(run, units);
  showFrame(run ? frameAt(run, time) : path ? startFrame(path) : null);
  if (run) say(describe(run));
  showButtons();
});

// ---- Drawing with a mouse or finger: a press that does not drag places a point ----

let press: { x: number; y: number; id: number } | null = null;
canvas.addEventListener('pointerdown', (event) => {
  // A second finger means pinch or pan, not a click.
  press = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY, id: event.pointerId } : null;
});
canvas.addEventListener('pointerup', (event) => {
  if (!drawing || !press || press.id !== event.pointerId) return;
  press = null;
  const spot = view.pick(event.clientX, event.clientY);
  if (spot) place(spot);
});
canvas.addEventListener('pointermove', (event) => {
  // Once it has dragged, it is not a click, even if it comes back to where it started.
  if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6) press = null;
  if (!drawing || event.pointerType !== 'mouse' || event.buttons !== 0) return;
  cursor = view.pick(event.clientX, event.clientY);
  view.setCursor(cursor);
});

// ---- Drawing with the keyboard ----

canvas.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const zoom = { '+': 0.85, '=': 0.85, '-': 1 / 0.85 }[event.key];
  const turn = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.06], ArrowDown: [0, 0.06] }[event.key];
  if (zoom || (turn && !drawing)) {
    event.preventDefault();
    view.turn(zoom ? 0 : turn![0], zoom ? 0 : turn![1], zoom ?? 1);
    return;
  }
  if (!drawing) return;
  const { xmin, xmax, ymin, ymax } = mountain.terrain.bounds;
  if (event.key === 'Enter') {
    event.preventDefault();
    if (cursor && !event.repeat) place(cursor);
    return;
  }
  const step = ((xmax - xmin) / 200) * (event.shiftKey ? 8 : 1);
  const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key];
  if (!move) return;
  event.preventDefault();
  const [x, y] = cursor ?? clicks.at(-1) ?? mountain.example[0];
  cursor = [Math.min(Math.max(x + move[0], xmin), xmax), Math.min(Math.max(y + move[1], ymin), ymax)];
  view.setCursor(cursor);
});
addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && drawing) setDrawing(false);
  if (event.key !== ' ' || (event.target as Element).closest('button, select, input')) return;
  event.preventDefault();
  togglePlay();
});

chooseMountain('demo');

/** Tell the view how much of the screen the panels cover. */
function measurePanels(): void {
  const setup = $<HTMLElement>('setup').getBoundingClientRect();
  const readout = $<HTMLElement>('readout').getBoundingClientRect();
  const bottom = innerHeight - $<HTMLElement>('dock').getBoundingClientRect().top;
  const phone = matchMedia('(max-width: 760px), (max-height: 600px)').matches;
  view.setInsets(
    phone
      ? { left: 0, right: 0, top: Math.max(setup.bottom, readout.bottom), bottom }
      : { left: setup.right, right: innerWidth - readout.left, top: 0, bottom },
  );
}
const panels = new ResizeObserver(measurePanels);
for (const id of ['setup', 'readout', 'dock']) panels.observe($(id));
addEventListener('resize', measurePanels);
