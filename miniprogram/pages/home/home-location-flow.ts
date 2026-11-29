import type { Coordinate } from '../../models/store';
import type { HomeView } from '../../services/app-events';
import { RepositoryError } from '../../services/repositories/errors';

export type HomeLocationResult =
  | { status: 'located'; origin: Coordinate }
  | { status: 'denied' | 'unavailable' | 'cancelled' | 'ignored' };

interface HomeLocationDependencies {
  locate(): Promise<Coordinate>;
  recoverPermission(): Promise<boolean>;
  confirmPermissionRecovery(): Promise<boolean>;
}

export function shouldLocateOnMapEntry(currentView: HomeView, nextView: HomeView): boolean {
  return currentView !== 'map' && nextView === 'map';
}

export class HomeLocationFlow {
  private active = false;
  private disposed = false;
  private version = 0;

  constructor(private readonly dependencies: HomeLocationDependencies) {}

  invalidate(): void {
    this.version += 1;
  }

  dispose(): void {
    this.disposed = true;
    this.version += 1;
  }

  async request(recoverDeniedPermission: boolean): Promise<HomeLocationResult> {
    if (this.active || this.disposed) return { status: 'ignored' };
    this.active = true;
    const requestVersion = this.version;
    const isCurrent = () => !this.disposed && requestVersion === this.version;

    try {
      if (recoverDeniedPermission) {
        const confirmed = await this.dependencies.confirmPermissionRecovery();
        if (!isCurrent()) return { status: 'ignored' };
        if (!confirmed) return { status: 'cancelled' };

        const enabled = await this.dependencies.recoverPermission();
        if (!isCurrent()) return { status: 'ignored' };
        if (!enabled) return { status: 'denied' };
      }

      const origin = await this.dependencies.locate();
      if (!isCurrent()) return { status: 'ignored' };
      return { status: 'located', origin };
    } catch (error) {
      if (!isCurrent()) return { status: 'ignored' };
      return error instanceof RepositoryError && error.code === 'PERMISSION'
        ? { status: 'denied' }
        : { status: 'unavailable' };
    } finally {
      this.active = false;
    }
  }
}
