import { describe, expect, it, vi } from 'vitest';
import {
  HomeLocationFlow,
  shouldLocateOnMapEntry
} from '../../miniprogram/pages/home/home-location-flow';
import { RepositoryError } from '../../miniprogram/services/repositories/errors';

function createDependencies() {
  return {
    locate: vi.fn(async () => ({ latitude: 23.1291, longitude: 113.2644 })),
    recoverPermission: vi.fn(async () => true),
    confirmPermissionRecovery: vi.fn(async () => true)
  };
}

describe('HomeLocationFlow', () => {
  it('locates directly on the first map entry', async () => {
    const dependencies = createDependencies();
    const flow = new HomeLocationFlow(dependencies);

    await expect(flow.request(false)).resolves.toEqual({
      status: 'located',
      origin: { latitude: 23.1291, longitude: 113.2644 }
    });
    expect(dependencies.confirmPermissionRecovery).not.toHaveBeenCalled();
  });

  it('confirms and recovers permission before locating', async () => {
    const dependencies = createDependencies();
    const flow = new HomeLocationFlow(dependencies);

    await expect(flow.request(true)).resolves.toMatchObject({ status: 'located' });
    expect(dependencies.confirmPermissionRecovery).toHaveBeenCalledTimes(1);
    expect(dependencies.recoverPermission).toHaveBeenCalledTimes(1);
    expect(dependencies.locate).toHaveBeenCalledTimes(1);
  });

  it('stops when the user cancels permission recovery', async () => {
    const dependencies = createDependencies();
    dependencies.confirmPermissionRecovery.mockResolvedValue(false);
    const flow = new HomeLocationFlow(dependencies);

    await expect(flow.request(true)).resolves.toEqual({ status: 'cancelled' });
    expect(dependencies.recoverPermission).not.toHaveBeenCalled();
    expect(dependencies.locate).not.toHaveBeenCalled();
  });

  it('keeps the denied state when settings remain disabled', async () => {
    const dependencies = createDependencies();
    dependencies.recoverPermission.mockResolvedValue(false);
    const flow = new HomeLocationFlow(dependencies);

    await expect(flow.request(true)).resolves.toEqual({ status: 'denied' });
    expect(dependencies.locate).not.toHaveBeenCalled();
  });

  it('maps typed failures to denied and other failures to unavailable', async () => {
    const deniedDependencies = createDependencies();
    deniedDependencies.locate.mockRejectedValue(
      new RepositoryError('PERMISSION', '定位权限未开启')
    );
    const unavailableDependencies = createDependencies();
    unavailableDependencies.locate.mockRejectedValue(new Error('device error'));

    await expect(new HomeLocationFlow(deniedDependencies).request(false)).resolves.toEqual({
      status: 'denied'
    });
    await expect(new HomeLocationFlow(unavailableDependencies).request(false)).resolves.toEqual({
      status: 'unavailable'
    });
  });

  it('ignores parallel and invalidated results', async () => {
    let resolveLocation: ((value: { latitude: number; longitude: number }) => void) | undefined;
    const dependencies = createDependencies();
    dependencies.locate.mockImplementation(
      () => new Promise((resolve) => { resolveLocation = resolve; })
    );
    const flow = new HomeLocationFlow(dependencies);

    const first = flow.request(false);
    await expect(flow.request(false)).resolves.toEqual({ status: 'ignored' });
    flow.invalidate();
    resolveLocation?.({ latitude: 23.1291, longitude: 113.2644 });
    await expect(first).resolves.toEqual({ status: 'ignored' });
    expect(dependencies.locate).toHaveBeenCalledTimes(1);
  });

  it('ignores an in-flight result and future requests after disposal', async () => {
    let resolveLocation: ((value: { latitude: number; longitude: number }) => void) | undefined;
    const dependencies = createDependencies();
    dependencies.locate.mockImplementation(
      () => new Promise((resolve) => { resolveLocation = resolve; })
    );
    const flow = new HomeLocationFlow(dependencies);

    const pending = flow.request(false);
    flow.dispose();
    resolveLocation?.({ latitude: 23.1291, longitude: 113.2644 });

    await expect(pending).resolves.toEqual({ status: 'ignored' });
    await expect(flow.request(false)).resolves.toEqual({ status: 'ignored' });
    expect(dependencies.locate).toHaveBeenCalledTimes(1);
  });

  it('requests location only when entering map from another view', () => {
    expect(shouldLocateOnMapEntry('stores', 'map')).toBe(true);
    expect(shouldLocateOnMapEntry('map', 'map')).toBe(false);
    expect(shouldLocateOnMapEntry('map', 'favorites')).toBe(false);
  });
});
