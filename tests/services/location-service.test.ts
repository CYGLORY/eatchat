import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { LocationService } from '../../miniprogram/services/location-service';

describe('LocationService', () => {
  it('does not request location during construction', () => {
    const getFuzzyLocation = vi.fn();
    new LocationService(getFuzzyLocation);
    expect(getFuzzyLocation).not.toHaveBeenCalled();
  });

  it('returns gcj02 coordinates after an explicit locate call', async () => {
    const getFuzzyLocation = vi.fn((options) =>
      options.success({ latitude: 23.1291, longitude: 113.2644 })
    );
    const service = new LocationService(getFuzzyLocation);
    await expect(service.locate()).resolves.toEqual({ latitude: 23.1291, longitude: 113.2644 });
    expect(getFuzzyLocation).toHaveBeenCalledWith(expect.objectContaining({ type: 'gcj02' }));
  });

  it('maps denied permission to a typed permission error', async () => {
    const service = new LocationService((options) =>
      options.fail({ errMsg: 'getFuzzyLocation:fail auth deny' })
    );
    await expect(service.locate()).rejects.toMatchObject({ code: 'PERMISSION' });
  });

  it('maps other failures to unavailable', async () => {
    const service = new LocationService((options) =>
      options.fail({ errMsg: 'getFuzzyLocation:fail system error' })
    );
    await expect(service.locate()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('keeps granted location permission without opening settings', async () => {
    const getSetting = vi.fn((options) => options.success({ userFuzzyLocation: true }));
    const openSetting = vi.fn();
    const service = new LocationService(vi.fn(), getSetting, openSetting);

    await expect(service.recoverPermission()).resolves.toBe(true);
    expect(openSetting).not.toHaveBeenCalled();
  });

  it('opens settings after denial and returns the updated permission', async () => {
    const getSetting = vi.fn((options) => options.success({ userFuzzyLocation: false }));
    const openSetting = vi.fn((options) => options.success({ userFuzzyLocation: true }));
    const service = new LocationService(vi.fn(), getSetting, openSetting);

    await expect(service.recoverPermission()).resolves.toBe(true);
    expect(openSetting).toHaveBeenCalledTimes(1);
  });

  it('returns false when location remains disabled after settings', async () => {
    const service = new LocationService(
      vi.fn(),
      (options) => options.success({ userFuzzyLocation: false }),
      (options) => options.success({ userFuzzyLocation: false })
    );

    await expect(service.recoverPermission()).resolves.toBe(false);
  });

  it('maps settings failures to unavailable', async () => {
    const service = new LocationService(
      vi.fn(),
      (options) => options.fail({ errMsg: 'getSetting:fail system error' }),
      vi.fn()
    );

    await expect(service.recoverPermission()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('maps open settings failures to unavailable', async () => {
    const service = new LocationService(
      vi.fn(),
      (options) => options.success({ userFuzzyLocation: false }),
      (options) => options.fail({ errMsg: 'openSetting:fail system error' })
    );

    await expect(service.recoverPermission()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('does not request precise map user location in the store-map component', async () => {
    const [template, component] = await Promise.all([
      readFile('miniprogram/components/store-map/index.wxml', 'utf8'),
      readFile('miniprogram/components/store-map/index.ts', 'utf8')
    ]);
    // <map> with show-location triggers scope.userLocation; the project uses
    // wx.getFuzzyLocation so the native user-location dot must stay disabled.
    expect(template).not.toMatch(/\bshow-location\b/);
    expect(component).not.toContain('showUserLocation');
  });
});
