import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import '../components/index.js';
import type { CapSheet } from '../components/cap-sheet.js';

type Internals = {
  currentOffsetPx: number;
  detentOffsetsPx: number[];
  scheduleRemeasure(): void;
};

/** Mutable layout so a test can resize the viewport (fold, unfold, rotation) mid-presentation. */
const layout = { viewHeight: 844, contentHeight: 400 };

function rect(top: number, height: number): DOMRect {
  return {
    x: 0,
    y: top,
    width: 390,
    height,
    top,
    left: 0,
    right: 390,
    bottom: top + height,
    toJSON: () => ({}),
  } as DOMRect;
}

function mountSheet(): CapSheet {
  const sheet = document.createElement('cap-sheet') as CapSheet;
  sheet.setAttribute('content-placement', 'bottom');
  sheet.setAttribute('detents', '200px');
  sheet.innerHTML = `
    <cap-sheet-view>
      <cap-sheet-backdrop></cap-sheet-backdrop>
      <cap-sheet-content><cap-sheet-handle></cap-sheet-handle></cap-sheet-content>
    </cap-sheet-view>
  `;
  document.body.append(sheet);

  const internals = sheet.controller as unknown as Internals;
  // Detent probes: jsdom has no layout, so report the pixel length the probe was given.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return rect(0, Number.parseFloat(this.style.height) || 0);
  });
  // Own properties, so they win over the prototype mock above.
  Object.defineProperty(sheet.querySelector('cap-sheet-view')!, 'getBoundingClientRect', {
    configurable: true,
    value: () => rect(0, layout.viewHeight),
  });
  // The rendered rect follows the current transform, like a real browser.
  Object.defineProperty(sheet.querySelector('cap-sheet-content')!, 'getBoundingClientRect', {
    configurable: true,
    value: () =>
      rect(layout.viewHeight - layout.contentHeight + (internals.currentOffsetPx || 0), layout.contentHeight),
  });
  return sheet;
}

function holdAnimations(sheet: CapSheet): (() => void)[] {
  const pending: (() => void)[] = [];
  const hold = (): Animation => {
    let resolve: () => void = () => undefined;
    const finished = new Promise<void>((done) => {
      resolve = done;
    });
    pending.push(() => resolve());
    return { finished, cancel: () => undefined } as unknown as Animation;
  };
  for (const selector of ['cap-sheet-content', 'cap-sheet-backdrop']) {
    Object.defineProperty(sheet.querySelector(selector) as HTMLElement, 'animate', { configurable: true, value: hold });
  }
  return pending;
}

beforeAll(() => {
  if (!HTMLElement.prototype.animate) {
    HTMLElement.prototype.animate = vi.fn(() => ({
      finished: Promise.resolve(),
      cancel: vi.fn(),
    })) as unknown as typeof HTMLElement.prototype.animate;
  }
});

beforeEach(() => {
  document.body.innerHTML = '';
  layout.viewHeight = 844;
  layout.contentHeight = 400;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('viewport resize (fold, unfold, rotation)', () => {
  it('re-snaps an idle sheet to the remeasured detent', async () => {
    const sheet = mountSheet();
    sheet.controller.connect();
    await sheet.present({ animation: { duration: 0 } });
    const internals = sheet.controller as unknown as Internals;
    expect(internals.currentOffsetPx).toBeCloseTo(200, 3);

    layout.contentHeight = 300;
    internals.scheduleRemeasure();
    await vi.advanceTimersByTimeAsync(32);

    expect(internals.detentOffsetsPx[1]).toBeCloseTo(100, 3);
    expect(internals.currentOffsetPx).toBeCloseTo(100, 3);
  });

  it('lands a presentation that was running during the resize on the remeasured detent', async () => {
    const sheet = mountSheet();
    sheet.controller.connect();
    const pending = holdAnimations(sheet);
    const internals = sheet.controller as unknown as Internals;

    const presented = sheet.present({ animation: { duration: 300 } });
    expect(sheet.controller.status).toBe('entering');
    expect(internals.detentOffsetsPx[1]).toBeCloseTo(200, 3);

    // The device folds while the sheet is still sliding in.
    layout.contentHeight = 300;
    internals.scheduleRemeasure();
    await vi.advanceTimersByTimeAsync(32);
    expect(internals.detentOffsetsPx[1]).toBeCloseTo(100, 3);

    pending.splice(0).forEach((finish) => finish());
    await vi.runAllTimersAsync();
    await presented;

    expect(sheet.controller.status).toBe('idle');
    expect(sheet.controller.activeDetent).toBe(1);
    expect(internals.currentOffsetPx).toBeCloseTo(100, 3);
  });

  it('applies a resize that arrived after a detent step superseded the reduced-motion entrance fade', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    const sheet = mountSheet();
    sheet.controller.connect();
    const pending = holdAnimations(sheet);
    const internals = sheet.controller as unknown as Internals;

    // Present at the full detent; the entrance is a fade that stays pending.
    const presented = sheet.present({ detent: 2 });
    // A detent step snaps immediately and supersedes the fade's target.
    await sheet.controller.stepTo(1);
    expect(internals.currentOffsetPx).toBeCloseTo(200, 3);

    layout.contentHeight = 300;
    internals.scheduleRemeasure();
    await vi.advanceTimersByTimeAsync(32);

    pending.splice(0).forEach((finish) => finish());
    await vi.runAllTimersAsync();
    await presented;

    expect(sheet.controller.activeDetent).toBe(1);
    expect(internals.currentOffsetPx).toBeCloseTo(100, 3);
  });
});
