import { expect, it } from 'vitest';
import { switchLive, switchThreat } from './liveSwitch';

it('the threat switch follows what is on the board', () => {
  const off = { on: false, threat: false };
  const threats = switchThreat(off);
  expect(threats).toEqual({ on: true, threat: true });
  expect(switchThreat(threats)).toEqual({ on: true, threat: false });
  // off and on again: the engine's moves, and the next X shows threats
  const again = switchLive(switchLive(threats));
  expect(again).toEqual({ on: true, threat: false });
  expect(switchThreat(again).threat).toBe(true);
  expect(switchThreat(switchLive(threats))).toEqual({ on: true, threat: true });
});
