import { describe, expect, it } from 'vitest';
import { entryKey, readScrolls, remember, type Scrolls } from './scrollMemory';

describe('scroll memory', () => {
  it('keeps the latest position of each history entry and drops the oldest entries', () => {
    const s: Scrolls = new Map();
    remember(s, 'a', 10.4);
    for (let i = 0; i < 59; i++) remember(s, `k${i}`, i);
    remember(s, 'a', 900);
    remember(s, 'new', 1);
    expect(s.size).toBe(60);
    expect(s.get('a')).toBe(900);
    expect(s.has('k0')).toBe(false);
  });

  it('tells the first entry of one page from that of another', () => {
    expect(entryKey('default', '/games')).not.toBe(entryKey('default', '/insights'));
    expect(entryKey('x1', '/games')).toBe('x1');
  });

  it('survives anything found in storage', () => {
    expect(readScrolls(null).size).toBe(0);
    expect(readScrolls('nope').size).toBe(0);
    expect(readScrolls('{"a":1}').size).toBe(0);
    expect([...readScrolls('[["a",5],["b","x"],3]')]).toEqual([['a', 5]]);
  });
});
