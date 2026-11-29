import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('home location wiring', () => {
  it('keeps the manual locate button and wires the guarded flow', async () => {
    const [page, template, appConfig, locationService] = await Promise.all([
      readFile('miniprogram/pages/home/index.ts', 'utf8'),
      readFile('miniprogram/components/store-map/index.wxml', 'utf8'),
      readFile('miniprogram/app.json', 'utf8'),
      readFile('miniprogram/services/location-service.ts', 'utf8')
    ]);

    expect(template).toContain('bindtap="handleLocate"');
    expect(page).toContain('new HomeLocationFlow({');
    expect(page).toContain('shouldLocateOnMapEntry(this.data.activeView, view)');
    expect(page).toContain('this.locationFlow?.invalidate()');
    expect(page).toContain('this.locationFlow?.dispose()');
    expect(page).toContain('void this.handleLocate()');
    expect(page).toContain('this.locationFlow?.request(this.data.locationDenied)');
    expect(appConfig).toContain('"requiredPrivateInfos": ["getFuzzyLocation"]');
    expect(appConfig).toContain('"scope.userFuzzyLocation"');
    expect(appConfig).not.toContain('"getLocation"');
    expect(locationService).toContain('wx.getFuzzyLocation(options)');
    expect(locationService).toContain("authSetting['scope.userFuzzyLocation']");
    expect(locationService).not.toContain('wx.getLocation(');
  });
});
