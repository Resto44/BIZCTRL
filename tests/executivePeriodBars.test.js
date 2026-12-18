import { describe, expect, it } from 'vitest';
import { periodBars } from '../src/lib/executiveSnapshotPresentation';

describe('Snapshot comparison rails', () => {
  it('distinguishes unavailable amounts from explicit zero', () => {
    for (const value of [null,undefined,NaN,'',Infinity]) {
      expect(periodBars(value,10)).toBeNull();
      expect(periodBars(10,value)).toBeNull();
    }
    expect(periodBars(0,0).now.width).toBe('0%');
    expect(periodBars(10,0).delta).toBe(10);
  });
  it('compares signed amounts from a common baseline', () => {
    const pair = periodBars(-150,50);
    expect(pair.zero).toBe('75%');
    expect(pair.now).toEqual({left:'0%',width:'75%'});
    expect(pair.before).toEqual({left:'75%',width:'25%'});
    expect(periodBars(-20,-40).delta).toBe(20);
    expect(periodBars(25,100).now.width).toBe('25%');
  });
});
