interface PrivacyRequirement {
  event: unknown;
  needAuthorization: boolean;
}
type PrivacyResolve = (requirement: PrivacyRequirement) => void;

interface WxPrivacy {
  onNeedPrivacyAuthorize?: (handler: (resolve: PrivacyResolve, event: unknown) => void) => void;
  offNeedPrivacyAuthorize?: (handler: (resolve: PrivacyResolve, event: unknown) => void) => void;
  getPrivacySetting?: (options: {
    success?: (res: { needAuthorization: boolean; privacyContractName?: string }) => void;
    fail?: () => void;
  }) => void;
  openPrivacyContract?: (options: { fail?: () => void }) => void;
}

type Listener = () => void;

class PrivacyService {
  private resolveFn: PrivacyResolve | undefined;
  private event: unknown;
  private handler: ((resolve: PrivacyResolve, event: unknown) => void) | undefined;
  private readonly listeners = new Set<Listener>();
  private contractName = '《隐私保护指引》';

  register(): void {
    const wxPrivacy = wx as unknown as WxPrivacy;
    this.handler = (resolve, event) => {
      this.resolveFn = resolve;
      this.event = event;
      this.emit();
    };
    if (wxPrivacy.onNeedPrivacyAuthorize && this.handler) {
      wxPrivacy.onNeedPrivacyAuthorize(this.handler);
    }
    if (wxPrivacy.getPrivacySetting) {
      wxPrivacy.getPrivacySetting({
        success: (res) => {
          if (res.needAuthorization) {
            this.contractName = res.privacyContractName || this.contractName;
            this.emit();
          }
        },
        fail: () => {}
      });
    }
  }

  getContractName(): string {
    return this.contractName;
  }

  isVisible(): boolean {
    return this.resolveFn !== undefined;
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  openContract(): void {
    const wxPrivacy = wx as unknown as WxPrivacy;
    if (wxPrivacy.openPrivacyContract) {
      wxPrivacy.openPrivacyContract({ fail: () => {} });
    }
  }

  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }

  agree(): void {
    const resolveFn = this.resolveFn;
    this.resolveFn = undefined;
    this.event = undefined;
    if (resolveFn) resolveFn({ event: this.event, needAuthorization: false });
  }

  refuse(): void {
    const resolveFn = this.resolveFn;
    this.resolveFn = undefined;
    this.event = undefined;
    if (resolveFn) resolveFn({ event: this.event, needAuthorization: true });
  }
}

export const privacyService = new PrivacyService();
