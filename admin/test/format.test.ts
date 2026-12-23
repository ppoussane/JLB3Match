import { describe, expect, it } from 'vitest';
import { count, duration, meters } from '../src/lib/format';
import { axisStep } from '../src/pages/race/DayColumns';

describe("Jaddeh's numbers", () => {
  it('counts one and many', () => {
    expect(count(1, 'play')).toBe('1 play');
    expect(count(0, 'play')).toBe('0 plays');
    expect(count(1234, 'play')).toBe('1,234 plays');
  });

  it('says how far in meters, then kilometers', () => {
    expect(meters(0)).toBe('0 m');
    expect(meters(999)).toBe('999 m');
    expect(meters(1000)).toBe('1.0 km');
    expect(meters(12_345)).toBe('12.3 km');
    expect(meters(1_204_000)).toBe('1,204 km');
  });

  it('says how long in the largest units that matter', () => {
    expect(duration(0)).toBe('0 s');
    expect(duration(45.4)).toBe('45 s');
    expect(duration(59.8)).toBe('1 min');
    expect(duration(12 * 60 + 20)).toBe('12 min');
    expect(duration(3 * 3600)).toBe('3 h');
    expect(duration(3 * 3600 + 20 * 60)).toBe('3 h 20 min');
    expect(duration(86 * 3600 + 1800)).toBe('87 h');
  });
});

describe('the chart of plays a day', () => {
  it('has two steps to its top line, in round numbers the highest day fits under', () => {
    const cases: [number, number][] = [
      [0, 1],
      [2, 1],
      [3, 2],
      [9, 5],
      [40, 20],
      [41, 25],
      [84, 50],
      [201, 200],
      [1000, 500],
    ];
    for (const [most, step] of cases) expect(axisStep(most), String(most)).toBe(step);
  });
});
