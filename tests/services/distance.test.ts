import { describe, expect, it } from 'vitest';
import { distanceMeters } from '../../miniprogram/services/distance';

describe('distanceMeters', () => {
  it('returns zero for the same point', () => {
    const point = { latitude: 23.1291, longitude: 113.2644 };
    expect(distanceMeters(point, point)).toBe(0);
  });

  it('calculates a known Guangzhou distance', () => {
    const distance = distanceMeters(
      { latitude: 23.1291, longitude: 113.2644 },
      { latitude: 23.1291, longitude: 113.2744 }
    );
    expect(distance).toBeCloseTo(1023, -1);
  });
});
