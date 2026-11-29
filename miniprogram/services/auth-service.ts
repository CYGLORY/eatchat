import type { VisitorProfile } from '../models/profile';
import type { ProfileRepository } from './repositories/contracts';

export interface AuthService {
  isAvailable(): boolean;
  beginLogin(): Promise<VisitorProfile>;
}

class DisabledAuthService implements AuthService {
  isAvailable(): boolean { return false; }
  async beginLogin(): Promise<never> {
    throw new Error('登录仅在云端环境可用');
  }
}

class CloudAuthService implements AuthService {
  constructor(private readonly profileRepository: ProfileRepository) {}

  isAvailable(): boolean { return true; }

  async beginLogin(): Promise<VisitorProfile> {
    const profile = await this.profileRepository.getVisitorProfile();
    if (profile.authenticated) return profile;
    return await this.profileRepository.initializeProfile();
  }
}

let _authService: AuthService | undefined;
let _profileRepository: ProfileRepository | undefined;

export function setAuthProfileRepository(repo: ProfileRepository): void {
  _profileRepository = repo;
  _authService = undefined;
}

export function getAuthService(): AuthService {
  if (_authService) return _authService;
  _authService = (_profileRepository != null)
    ? new CloudAuthService(_profileRepository)
    : new DisabledAuthService();
  return _authService;
}

export function resetAuthServiceForTests(): void {
  _authService = undefined;
  _profileRepository = undefined;
}

export const authService: AuthService = getAuthService();
