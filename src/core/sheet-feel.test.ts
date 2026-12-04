import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import '../components/index.js';
import type { CapSheet } from '../components/cap-sheet.js';

import { CAP_SHEETS_CSS } from './styles.js';

type Internals = {
  limitOffset(offsetPx: number): number;
  nearestDetentForOffset(offsetPx: number, velocity: number): number;
  applyOffset(offsetPx: number, status: string): void;
  detentOffsetsPx: number[];
  hiddenOffsetPx: number;
  currentOffsetPx: number;
};

const rect = (y: number, height: number): DOMRect =>
  ({ x: 0, y, width: 390, height, top: y, left: 0, right: 390, bottom: y + height, toJSON: () => ({}) }) as DOMRect;

function mountSheet(id: string, parent: HTMLElement = document.body, body = ''): CapSheet {
  const sheet = document.createElement('cap-sheet') as CapSheet;
  sheet.id = id;
  sheet.setAttribute('content-placement', 'bottom');
  sheet.setAttribute('detents', '400px');
  sheet.innerHTML = `
    <cap-sheet-view>
      <cap-sheet-backdrop></cap-sheet-backdrop>
      <cap-sheet-content style="height: 800px">
        <cap-sheet-handle></cap-sheet-handle>
        <cap-sheet-title>Title ${id}</cap-sheet-title>
        ${body}
      </cap-sheet-content>
    </cap-sheet-view>
  `;
  parent.append(sheet);
  vi.spyOn(sheet.querySelector('cap-sheet-view')!, 'getBoundingClientRect').mockReturnValue(rect(0, 844));
  vi.spyOn(sheet.querySelector('cap-sheet-content')!, 'getBoundingClientRect').mockReturnValue(rect(44, 800));
  return sheet;
}

function recordAnimationOptions(sheet: CapSheet): KeyframeAnimationOptions[] {
  const calls: KeyframeAnimationOptions[] = [];
  const content = sheet.querySelector('cap-sheet-content') as HTMLElement;
  Object.defineProperty(content, 'animate', {
    configurable: true,
    value: (_keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
      calls.push(options);
      return { finished: Promise.resolve(), cancel: vi.fn() } as unknown as Animation;
    },
  });
  return calls;
}

function internals(sheet: CapSheet): Internals {
  return sheet.controller as unknown as Internals;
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
  document.documentElement.removeAttribute('style');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('default motion timing', () => {
  it('exits faster than it enters unless a duration is set', async () => {
    const sheet = mountSheet('timing');
    const calls = recordAnimationOptions(sheet);

    await sheet.present();
    await sheet.dismiss();
    expect(calls.map((call) => call.duration)).toEqual([420, 300]);

    sheet.controller.configure({ exitingAnimationSettings: { duration: 500 } });
    await sheet.present({ animation: { preset: 'snappy' } });
    await sheet.dismiss();
    await sheet.present();
    await sheet.dismiss({ animation: { preset: 'snappy' } });
    expect(calls.slice(2).map((call) => call.duration)).toEqual([260, 500, 420, 500]);
  });
});

describe('drag feel', () => {
  it('rubber-bands past the open end with a bounded, increasingly stiff overshoot', async () => {
    const sheet = mountSheet('rubber');
    await sheet.present({ animation: { skip: true } });
    const controller = internals(sheet);

    const small = controller.limitOffset(-40);
    const huge = controller.limitOffset(-10_000);
    expect(small).toBeLessThan(0);
    expect(small).toBeGreaterThan(-40 * 0.3 - 0.01);
    // Never further than 4em (64px) past the end, however far the pointer goes.
    expect(huge).toBeGreaterThan(-64);
    expect(huge).toBeLessThan(controller.limitOffset(-1_000));
  });

  it('rubber-bands below the lowest detent when swipe dismissal is off', async () => {
    const sheet = mountSheet('no-dismiss');
    sheet.setAttribute('swipe-dismissal', 'false');
    await sheet.present({ animation: { skip: true } });
    const controller = internals(sheet);
    controller.detentOffsetsPx = [800, 400, 0];
    controller.hiddenOffsetPx = 800;
    const lowest = 400;

    const pulled = controller.limitOffset(lowest + 300);
    expect(pulled).toBeGreaterThan(lowest);
    expect(pulled).toBeLessThan(lowest + 64);
  });

  it('flings to the next detent ahead of the release point, never back past it', async () => {
    const sheet = mountSheet('fling');
    await sheet.present({ animation: { skip: true } });
    const controller = internals(sheet);
    controller.detentOffsetsPx = [800, 400, 0];
    sheet.controller.activeDetent = 2;

    // Dragged from fully open past the 400px detent, then flicked down: dismiss, not back up to it.
    expect(controller.nearestDetentForOffset(450, 900)).toBe(0);
    // A strong flick down from fully open skips straight past the middle detent.
    expect(controller.nearestDetentForOffset(20, 6_000)).toBe(0);
    // A modest flick down from fully open stops at the middle detent.
    expect(controller.nearestDetentForOffset(20, 900)).toBe(1);
    // Flicked up from near the bottom lands on the middle detent first.
    expect(controller.nearestDetentForOffset(700, -900)).toBe(1);
    // Slow releases still snap to the nearest detent.
    expect(controller.nearestDetentForOffset(450, 100)).toBe(1);
  });

  it('shortens the settle after a fast release so the sheet keeps the finger speed', async () => {
    const sheet = mountSheet('momentum');
    await sheet.present({ animation: { skip: true } });
    const calls = recordAnimationOptions(sheet);
    const handle = sheet.querySelector('cap-sheet-handle')!;
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const fire = (type: string, clientY: number): void => {
      handle.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, clientY }));
    };

    // Fast downward flick of 100px in 40ms (2500 px/s) from fully open.
    fire('pointerdown', 100);
    for (let step = 1; step <= 4; step += 1) {
      now += 10;
      fire('pointermove', 100 + step * 25);
    }
    fire('pointerup', 200);
    await Promise.resolve();

    expect(calls).toHaveLength(1);
    expect(calls[0].duration).toBeLessThan(420);
    expect(calls[0].duration).toBeGreaterThanOrEqual(180);
  });
});

describe('wheel and trackpad', () => {
  it('lets a scrollable area inside the sheet scroll before the sheet travels', async () => {
    const sheet = mountSheet(
      'wheel-scroll',
      document.body,
      '<cap-scroll><cap-scroll-content>x</cap-scroll-content></cap-scroll>',
    );
    await sheet.present({ animation: { skip: true } });
    const scroll = sheet.querySelector('cap-scroll') as HTMLElement;
    Object.defineProperty(scroll, 'scrollHeight', { configurable: true, value: 1_000 });
    Object.defineProperty(scroll, 'clientHeight', { configurable: true, value: 200 });
    scroll.scrollTop = 100;
    const before = internals(sheet).currentOffsetPx;

    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 40 });
    scroll.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(internals(sheet).currentOffsetPx).toBe(before);
  });

  it('moves the sheet like scrolled content once nothing inside can scroll', async () => {
    vi.useFakeTimers();
    const sheet = mountSheet('wheel-direction');
    await sheet.present({ detent: 1, animation: { skip: true } });
    const controller = internals(sheet);
    const start = controller.currentOffsetPx;
    expect(start).toBeGreaterThan(0);

    const handle = sheet.querySelector('cap-sheet-handle')!;
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 30 });
    handle.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    // Positive deltaY scrolls content up, so the sheet rises toward fully presented.
    expect(controller.currentOffsetPx).toBeCloseTo(start - 30, 5);
    vi.useRealTimers();
  });
});

describe('keyboard and accessibility', () => {
  it('closes only the front sheet on Escape', async () => {
    const first = mountSheet('first');
    const second = mountSheet('second');
    await first.present({ animation: { skip: true } });
    await second.present({ animation: { skip: true } });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(second.controller.presented).toBe(false);
    expect(first.controller.presented).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(first.controller.presented).toBe(false);
  });

  it('leaves an Escape already handled inside the sheet alone', async () => {
    const sheet = mountSheet('handled');
    await sheet.present({ animation: { skip: true } });
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    event.preventDefault();
    document.dispatchEvent(event);
    await Promise.resolve();
    expect(sheet.controller.presented).toBe(true);
  });

  it('puts aria-modal and the accessible name on the element with the dialog role', () => {
    const sheet = mountSheet('aria');
    const view = sheet.querySelector('cap-sheet-view')!;
    const content = sheet.querySelector('cap-sheet-content')!;
    const title = sheet.querySelector('cap-sheet-title')!;

    expect(view.getAttribute('role')).toBe('dialog');
    expect(view.getAttribute('aria-modal')).toBe('true');
    expect(view.getAttribute('aria-labelledby')).toBe(title.id);
    expect(content.hasAttribute('aria-modal')).toBe(false);
  });
});

describe('stacking', () => {
  it('recedes the sheet below continuously while the front sheet travels', async () => {
    const stack = document.createElement('cap-sheet-stack');
    stack.id = 'feel-stack';
    document.body.append(stack);
    const below = mountSheet('below', stack);
    const front = mountSheet('front', stack);
    const depth = (): number =>
      Number(below.querySelector('cap-sheet-content')!.style.getPropertyValue('--cap-sheet-stack-depth'));

    await below.present({ animation: { skip: true } });
    expect(depth()).toBe(0);

    await front.present({ animation: { skip: true } });
    // jsdom cannot measure CSS lengths, so give the front sheet real detents.
    const controller = internals(front);
    controller.detentOffsetsPx = [800, 400, 0];
    controller.hiddenOffsetPx = 800;
    controller.applyOffset(0, 'idle');
    expect(depth()).toBe(1);

    // Halfway between hidden and the lowest detent: the sheet below is halfway receded.
    controller.applyOffset(600, 'dragging');
    expect(depth()).toBeGreaterThan(0.4);
    expect(depth()).toBeLessThan(0.6);
  });
});

describe('page lock', () => {
  it('reserves the scrollbar gutter so the page does not shift when locked', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1_009 });
    vi.stubGlobal('innerWidth', 1_024);
    const sheet = mountSheet('gutter');

    await sheet.present({ animation: { skip: true } });
    expect(document.documentElement.style.getPropertyValue('scrollbar-gutter')).toBe('stable');

    await sheet.dismiss({ animation: { skip: true } });
    expect(document.documentElement.style.getPropertyValue('scrollbar-gutter')).toBe('');
    Reflect.deleteProperty(document.documentElement, 'clientWidth');
  });
});

describe('structural CSS polish', () => {
  it('promotes outlets only while a sheet moves', () => {
    expect(CAP_SHEETS_CSS).not.toMatch(/cap-sheet-outlet \{[^}]*will-change/);
    expect(CAP_SHEETS_CSS).toMatch(/cap-sheet-outlet\[data-sheet-status="dragging"\][^{]*\{[^}]*will-change/);
  });

  it('replaces the tap highlight with a press state on triggers and the handle', () => {
    expect(CAP_SHEETS_CSS).toMatch(/cap-sheet-trigger \{[^}]*-webkit-tap-highlight-color: transparent/);
    expect(CAP_SHEETS_CSS).toMatch(/:where\(cap-sheet-trigger\):active \{[^}]*opacity/);
    expect(CAP_SHEETS_CSS).toMatch(/cap-sheet-handle:active::before/);
  });
});
