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
    const controller = internals(sheet);
    // jsdom cannot measure CSS lengths: pin real detents and keep pointerdown from re-measuring.
    vi.spyOn(sheet.controller, 'remeasure').mockImplementation(() => undefined);
    controller.detentOffsetsPx = [800, 400, 0];
    controller.hiddenOffsetPx = 800;
    const calls = recordAnimationOptions(sheet);
    const handle = sheet.querySelector('cap-sheet-handle')!;
    let now = 1_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const fire = (type: string, clientY: number): void => {
      handle.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, clientY }));
    };
    /** Drag from the current position to `settleY - 40` slowly, then cover the last 40px at `speed` px/ms. */
    const drag = (lastStep: number): void => {
      fire('pointerdown', 100);
      now += 200;
      fire('pointermove', 440);
      for (let step = 1; step <= 4; step += 1) {
        now += 10;
        fire('pointermove', 440 + step * lastStep);
      }
      fire('pointerup', 440 + 4 * lastStep);
    };
    const startFullyOpen = (): void => {
      controller.applyOffset(0, 'idle');
      sheet.controller.activeDetent = 2;
    };

    // Slow release (100 px/s) near the middle detent: nearest snap with the default stepping duration.
    startFullyOpen();
    drag(1);
    await Promise.resolve();
    expect(sheet.controller.activeDetent).toBe(1);
    expect(calls.at(-1)?.duration).toBe(420);

    // Same spot, released at 1000 px/s, 20px short of the middle detent: settle shortened to the floor.
    startFullyOpen();
    drag(10);
    await Promise.resolve();
    expect(sheet.controller.activeDetent).toBe(1);
    expect(calls.at(-1)?.duration).toBe(180);

    // Fast flick (7500 px/s) from the middle detent toward dismissal: the 300ms exit is shortened too.
    controller.applyOffset(400, 'idle');
    sheet.controller.activeDetent = 1;
    fire('pointerdown', 100);
    now += 50;
    fire('pointermove', 110);
    for (let step = 1; step <= 4; step += 1) {
      now += 10;
      fire('pointermove', 110 + step * 75);
    }
    fire('pointerup', 410);
    await Promise.resolve();
    expect(sheet.controller.presented).toBe(false);
    expect(calls.at(-1)?.duration).toBe(180);
  });

  it('keeps the sign of an overshoot when choosing a fling target', async () => {
    const sheet = mountSheet('signed-fling');
    await sheet.present({ animation: { skip: true } });
    const controller = internals(sheet);
    controller.detentOffsetsPx = [800, 400, 0];
    // Released 10px past the open end while moving down: fully open is still ahead and nearest.
    expect(controller.nearestDetentForOffset(-10, 900)).toBe(2);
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

  it('lets the sheet take the wheel when an inner area at its edge contains overscroll', async () => {
    vi.useFakeTimers();
    const sheet = mountSheet(
      'wheel-contain',
      document.body,
      '<cap-scroll style="overscroll-behavior: contain"><cap-scroll-content>x</cap-scroll-content></cap-scroll>',
    );
    await sheet.present({ detent: 1, animation: { skip: true } });
    const content = sheet.querySelector('cap-sheet-content') as HTMLElement;
    const scroll = sheet.querySelector('cap-scroll') as HTMLElement;
    for (const [element, height] of [
      [content, 800],
      [scroll, 200],
    ] as const) {
      Object.defineProperty(element, 'scrollHeight', { configurable: true, value: height * 2 });
      Object.defineProperty(element, 'clientHeight', { configurable: true, value: height });
    }
    // The inner area is at its top; the content around it could still scroll up.
    scroll.scrollTop = 0;
    content.scrollTop = 100;
    const before = internals(sheet).currentOffsetPx;

    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -30 });
    scroll.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(internals(sheet).currentOffsetPx).not.toBe(before);
    vi.useRealTimers();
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

  it('gives Escape to a sheet that mounts already presented above another one', async () => {
    const first = mountSheet('opened-first');
    await first.present({ animation: { skip: true } });
    const second = document.createElement('cap-sheet') as CapSheet;
    second.id = 'mounted-presented';
    second.setAttribute('default-presented', '');
    second.innerHTML = '<cap-sheet-view><cap-sheet-content><button>ok</button></cap-sheet-content></cap-sheet-view>';
    document.body.append(second);
    expect(second.controller.presented).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(second.controller.presented).toBe(false);
    expect(first.controller.presented).toBe(true);
  });

  it('gives Escape to the visually front sheet of a stack, whatever the presentation order', async () => {
    const stack = document.createElement('cap-sheet-stack');
    stack.id = 'key-stack';
    document.body.append(stack);
    const rear = mountSheet('rear', stack);
    const front = mountSheet('front-key', stack);
    // The front (higher z-index) member opens first, the rear one second.
    await front.present({ animation: { skip: true } });
    await rear.present({ animation: { skip: true } });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(front.controller.presented).toBe(false);
    expect(rear.controller.presented).toBe(true);
  });

  it('gives Escape to the sheet on top in a mixed stack, whatever the presentation order', async () => {
    const stack = document.createElement('cap-sheet-stack');
    stack.id = 'mixed-stack';
    document.body.append(stack);
    const lower = mountSheet('mixed-lower', stack);
    const upper = mountSheet('mixed-upper', stack);
    const other = mountSheet('mixed-other');
    await upper.present({ animation: { skip: true } });
    await other.present({ animation: { skip: true } });
    await lower.present({ animation: { skip: true } });
    const zIndex = (sheet: CapSheet): number =>
      Number(sheet.querySelector('cap-sheet-view')!.style.getPropertyValue('--cap-sheet-z-index'));
    // upper renders above both the unstacked sheet and its own lower stack member.
    expect(zIndex(upper)).toBeGreaterThan(zIndex(other));
    expect(zIndex(upper)).toBeGreaterThan(zIndex(lower));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(upper.controller.presented).toBe(false);
    expect(other.controller.presented).toBe(true);
    expect(lower.controller.presented).toBe(true);

    // lower and other share z-index 1000: the view later in the document paints on top.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(other.controller.presented).toBe(false);
    expect(lower.controller.presented).toBe(true);
  });

  it('breaks equal z-index ties by document order, not presentation order', async () => {
    const back = mountSheet('tie-back');
    const front = mountSheet('tie-front');
    await front.present({ animation: { skip: true } });
    await back.present({ animation: { skip: true } });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(front.controller.presented).toBe(false);
    expect(back.controller.presented).toBe(true);
  });

  it('keeps the sheet on top interactive when a sheet underneath is presented later', async () => {
    const back = mountSheet('inert-back');
    const front = mountSheet('inert-front');
    await front.present({ animation: { skip: true } });
    await back.present({ animation: { skip: true } });

    // front paints on top (same z-index, later in the document), so it owns Escape and Tab and
    // must stay interactive; the sheet underneath is the one made inert.
    expect(front.inert).toBe(false);
    expect(front.hasAttribute('aria-hidden')).toBe(false);
    expect(back.inert).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(front.controller.presented).toBe(false);
    // Once the front sheet finishes its exit, the sheet underneath becomes the interactive one.
    await vi.waitFor(() => expect(back.inert).toBe(false));
    expect(back.hasAttribute('aria-hidden')).toBe(false);
  });

  it('keeps native Tab order inside a registered island', async () => {
    const sheet = mountSheet('island-tab', document.body, '<button id="inside">inside</button>');
    await sheet.present({ animation: { skip: true } });
    const island = document.createElement('div');
    island.innerHTML = '<button id="island-a">a</button><button id="island-b">b</button>';
    document.body.append(island);
    sheet.controller.registerIsland(island);
    const islandButton = island.querySelector('button')!;
    islandButton.focus();

    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(islandButton);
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

describe('stacking outlets', () => {
  it('applies the current stacking animation to an outlet registered later', async () => {
    const stack = document.createElement('cap-sheet-stack');
    stack.id = 'outlet-stack';
    document.body.append(stack);
    const below = mountSheet('outlet-below', stack);
    const front = mountSheet('outlet-front', stack);
    await below.present({ animation: { skip: true } });
    await front.present({ animation: { skip: true } });
    const controller = internals(front);
    controller.detentOffsetsPx = [800, 400, 0];
    controller.hiddenOffsetPx = 800;
    controller.applyOffset(0, 'idle');

    const outlet = document.createElement('cap-sheet-outlet') as HTMLElement & {
      stackingAnimation?: Record<string, [number, number]>;
    };
    outlet.setAttribute('for', 'outlet-below');
    outlet.stackingAnimation = { '--stacked': [0, 4] };
    document.body.append(outlet);
    // Depth 1 of 4: a quarter of the way.
    expect(outlet.style.getPropertyValue('--stacked')).toBe('1');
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

describe('page lock with an existing gutter', () => {
  it('keeps a page-defined two-sided scrollbar gutter', async () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1_009 });
    vi.stubGlobal('innerWidth', 1_024);
    const style = document.createElement('style');
    style.textContent = 'html { scrollbar-gutter: stable both-edges; }';
    document.head.append(style);
    const sheet = mountSheet('gutter-both');

    await sheet.present({ animation: { skip: true } });
    // No inline override: the stylesheet's `stable both-edges` stays in effect.
    expect(document.documentElement.style.getPropertyValue('scrollbar-gutter')).toBe('');
    expect(getComputedStyle(document.documentElement).getPropertyValue('scrollbar-gutter')).toBe('stable both-edges');

    await sheet.dismiss({ animation: { skip: true } });
    expect(document.documentElement.style.getPropertyValue('scrollbar-gutter')).toBe('');
    style.remove();
    Reflect.deleteProperty(document.documentElement, 'clientWidth');
  });
});

describe('structural CSS polish', () => {
  it('keeps the outlet containing block stable across sheet motion', () => {
    // Toggling will-change by status would move position: fixed descendants between the viewport
    // and the outlet as a sheet starts and stops moving.
    expect(CAP_SHEETS_CSS).toMatch(/cap-sheet-outlet \{[^}]*will-change: transform/);
    expect(CAP_SHEETS_CSS).not.toMatch(/cap-sheet-outlet\[data-sheet-status="[a-z]+"\][^{]*\{[^}]*will-change/);
  });

  it('replaces the tap highlight with a press state on triggers and the handle', () => {
    expect(CAP_SHEETS_CSS).toMatch(/cap-sheet-trigger \{[^}]*-webkit-tap-highlight-color: transparent/);
    expect(CAP_SHEETS_CSS).toMatch(/:where\(cap-sheet-trigger:active\) \{[^}]*opacity/);
    expect(CAP_SHEETS_CSS).toMatch(/cap-sheet-handle:active::before/);
  });
});
