import { describe, expect, it } from 'vitest';
import { createWakeLock } from './wakeLock';

const tick = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  let held = 0;
  let visible = true;
  let refuse = false;
  let changed = () => {};
  let drop = () => {};
  const set = createWakeLock({
    request: async () => {
      await tick();
      if (refuse) throw new Error('NotAllowedError');
      held++;
      let gone = () => {};
      drop = () => {
        held--;
        gone();
      };
      return {
        release: async () => drop(),
        addEventListener: (_t, fn) => {
          gone = fn;
        },
      };
    },
    visible: () => visible,
    onVisibilityChange: (fn) => {
      changed = fn;
    },
  });
  return {
    set,
    held: () => held,
    refuse: (v: boolean) => (refuse = v),
    show: (v: boolean) => {
      visible = v;
      if (!v && held) drop(); // what browsers do
      changed();
    },
  };
}

describe('screen wake lock', () => {
  it('holds while on and lets go after', async () => {
    const t = setup();
    t.set(true);
    t.set(true);
    await tick();
    await tick();
    expect(t.held()).toBe(1);
    t.set(false);
    await tick();
    expect(t.held()).toBe(0);
  });

  it('takes the lock again when the tab comes back, but not after the run', async () => {
    const t = setup();
    t.set(true);
    await tick();
    await tick();
    t.show(false);
    expect(t.held()).toBe(0);
    t.show(true);
    await tick();
    await tick();
    expect(t.held()).toBe(1);
    t.show(false);
    t.set(false);
    t.show(true);
    await tick();
    await tick();
    expect(t.held()).toBe(0);
  });

  it('does not keep a lock that arrives after it was switched off', async () => {
    const t = setup();
    t.set(true);
    t.set(false);
    await tick();
    await tick();
    expect(t.held()).toBe(0);
  });

  it('survives a refusal and tries again later', async () => {
    const t = setup();
    t.refuse(true);
    t.set(true);
    await tick();
    await tick();
    expect(t.held()).toBe(0);
    t.refuse(false);
    t.show(true);
    await tick();
    await tick();
    expect(t.held()).toBe(1);
  });
});
