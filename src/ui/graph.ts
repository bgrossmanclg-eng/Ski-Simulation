import type { Run } from '../physics/simulate.ts';
import { frameAt } from './playback.ts';
import { formatSpeed, ticks, type Units } from './units.ts';

const SVG = 'http://www.w3.org/2000/svg';
const MARGIN = { top: 26, right: 16, bottom: 24, left: 40 };

/** The speed-time graph. It is also the scrubber: drag on it, or focus it and use the arrow keys. */
export class SpeedGraph {
  private run: Run | null = null;
  private units: Units;
  private time = 0;
  private hover: number | null = null;
  private end = 1;
  private top = 1;
  private readonly cursor = document.createElementNS(SVG, 'g');
  private readonly hoverMark = document.createElementNS(SVG, 'g');

  constructor(
    private readonly svg: SVGSVGElement,
    private readonly tip: HTMLElement,
    units: Units,
    onScrub: (time: number) => void,
  ) {
    this.units = units;
    new ResizeObserver(() => this.draw()).observe(svg);

    const timeAt = (event: PointerEvent) => {
      const { left, width } = svg.getBoundingClientRect();
      const fraction = (event.clientX - left - MARGIN.left) / (width - MARGIN.left - MARGIN.right);
      return Math.min(Math.max(fraction, 0), 1) * this.end;
    };
    svg.addEventListener('pointerdown', (event) => {
      if (!this.run) return;
      svg.setPointerCapture(event.pointerId);
      this.setHover(null);
      onScrub(timeAt(event));
    });
    svg.addEventListener('pointermove', (event) => {
      if (!this.run) return;
      if (svg.hasPointerCapture(event.pointerId)) onScrub(timeAt(event));
      else if (event.pointerType === 'mouse') this.setHover(timeAt(event));
    });
    svg.addEventListener('pointerleave', () => this.setHover(null));
    svg.addEventListener('keydown', (event) => {
      const jump = event.shiftKey ? 5 : 0.5;
      const target = {
        ArrowLeft: this.time - jump,
        ArrowDown: this.time - jump,
        ArrowRight: this.time + jump,
        ArrowUp: this.time + jump,
        Home: 0,
        End: this.end,
      }[event.key];
      if (target === undefined || !this.run) return;
      event.preventDefault();
      onScrub(Math.min(Math.max(target, 0), this.end));
    });
  }

  setRun(run: Run | null, units: Units): void {
    this.run = run;
    this.units = units;
    this.setHover(null);
    this.draw();
  }

  setTime(time: number): void {
    this.time = time;
    this.place(this.cursor, time);
    if (!this.run) return;
    this.svg.setAttribute('aria-valuenow', time.toFixed(1));
    this.svg.setAttribute(
      'aria-valuetext',
      `${time.toFixed(1)} seconds, ${formatSpeed(frameAt(this.run, time).speed, this.units)}`,
    );
  }

  private setHover(time: number | null): void {
    this.hover = time;
    this.place(this.hoverMark, time);
    this.tip.hidden = time === null || !this.run;
    if (time === null || !this.run) return;
    this.tip.textContent = `${time.toFixed(1)} s, ${formatSpeed(frameAt(this.run, time).speed, this.units)}`;
    const half = this.tip.offsetWidth / 2;
    const x = Math.min(Math.max(this.x(time), half + 4), this.svg.clientWidth - half - 4);
    this.tip.style.left = `${x}px`;
  }

  private x(time: number): number {
    return MARGIN.left + (time / this.end) * (this.svg.clientWidth - MARGIN.left - MARGIN.right);
  }

  private y(speed: number): number {
    const height = this.svg.clientHeight - MARGIN.top - MARGIN.bottom;
    return MARGIN.top + height * (1 - (speed * this.units.speed.perSI) / this.top);
  }

  /** Move a hairline and its dot to a time on the curve. */
  private place(mark: SVGGElement, time: number | null): void {
    if (time === null || !this.run) {
      mark.setAttribute('visibility', 'hidden');
      return;
    }
    mark.setAttribute('visibility', 'visible');
    mark.setAttribute('transform', `translate(${this.x(time)} 0)`);
    mark.lastElementChild?.setAttribute('cy', String(this.y(frameAt(this.run, time).speed)));
  }

  private draw(): void {
    const { svg, run } = this;
    svg.replaceChildren();
    if (!run || svg.clientWidth === 0) return;
    const { samples } = run;
    const add = (parent: Element, tag: string, attributes: Record<string, string | number>, text?: string) => {
      const element = document.createElementNS(SVG, tag);
      for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
      if (text !== undefined) element.textContent = text;
      parent.append(element);
      return element;
    };

    this.end = Math.max(samples.at(-1)!.time, 0.01);
    let fastest = 0;
    for (const s of samples) fastest = Math.max(fastest, s.speed);
    const plotHeight = svg.clientHeight - MARGIN.top - MARGIN.bottom;
    const speedTicks = ticks(fastest * this.units.speed.perSI, Math.min(Math.max(Math.floor(plotHeight / 24), 1), 3));
    this.top = speedTicks.at(-1)!;
    svg.setAttribute('aria-valuemin', '0');
    svg.setAttribute('aria-valuemax', this.end.toFixed(1));

    const right = svg.clientWidth - MARGIN.right;
    const bottom = svg.clientHeight - MARGIN.bottom;
    for (const span of run.air) {
      const from = this.x(span.start.time);
      const width = Math.max(this.x(span.end.time) - from, 3);
      add(svg, 'rect', { class: 'air', x: from, y: MARGIN.top, width, height: bottom - MARGIN.top });
    }
    if (run.air.length > 0) {
      const labelX = Math.min(this.x(run.air[0].start.time), right - 24);
      add(svg, 'text', { x: labelX, y: MARGIN.top - 5 }, 'air');
    }
    for (const value of speedTicks) {
      const y = this.y(value / this.units.speed.perSI);
      add(svg, 'line', { class: 'grid', x1: MARGIN.left, x2: right, y1: y, y2: y });
      add(svg, 'text', { x: MARGIN.left - 8, y: y + 4, 'text-anchor': 'end' }, String(value));
    }
    for (const value of ticks(this.end, svg.clientWidth / 110)) {
      if (value > this.end || this.x(value) > right - 56) continue;
      add(svg, 'text', { x: this.x(value), y: bottom + 17, 'text-anchor': 'middle' }, String(value));
    }
    add(svg, 'text', { x: right, y: bottom + 17, 'text-anchor': 'end' }, 'seconds');
    add(svg, 'text', { class: 'title', x: 0, y: 13 }, `Speed (${this.units.speed.label})`);

    const d = samples.map((s, i) => `${i ? 'L' : 'M'}${this.x(s.time).toFixed(1)} ${this.y(s.speed).toFixed(1)}`);
    add(svg, 'path', { class: 'curve', d: d.join('') });

    for (const [mark, name] of [[this.hoverMark, 'hover'], [this.cursor, 'cursor']] as const) {
      mark.replaceChildren();
      mark.setAttribute('class', name);
      add(mark, 'line', { y1: MARGIN.top, y2: bottom });
      add(mark, 'circle', { r: 5 });
      svg.append(mark);
    }
    this.place(this.hoverMark, this.hover);
    this.setTime(this.time);
  }
}
