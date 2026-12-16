/**
 * Open-Core neutral extension boundary for OpenMingor.
 * Commercial or third-party extensions implement these interfaces outside
 * the Apache-2.0 core repository without coupling core logic to proprietary services.
 */

export interface AuthSession {
  userId: string;
  displayName?: string;
  accessToken: string;
  expiresAt: number;
}

export interface AuthProvider {
  readonly id: string;
  getSession(): Promise<AuthSession | null>;
  signIn(): Promise<AuthSession>;
  signOut(): Promise<void>;
}

export interface ManagedModelGateway {
  readonly id: string;
  readonly baseUrl: string;
  getAuthHeaders(): Promise<Record<string, string>>;
}

export interface RemoteSandboxSession {
  sessionId: string;
  webrtcSignalingUrl: string;
  cdpEndpointUrl?: string;
}

export interface RemoteSandboxDriver {
  readonly id: string;
  createSession(options: { region?: string; ttlSeconds?: number }): Promise<RemoteSandboxSession>;
  destroySession(sessionId: string): Promise<void>;
}

export interface ThemeCatalogItem {
  id: string;
  name: string;
  rendererType: "webgl2" | "canvas2d" | "rive";
  downloadUrl: string;
  sha256: string;
}

export interface ThemeCatalogProvider {
  readonly id: string;
  listThemes(): Promise<ThemeCatalogItem[]>;
}

export interface EnterprisePolicyRule {
  id: string;
  blockedTools?: string[];
  enforcedExecutionMode?: "host_native" | "virtual_stage" | "auto";
  additionalPrivacyApps?: string[];
}

export interface EnterprisePolicyProvider {
  readonly id: string;
  fetchPolicy(): Promise<EnterprisePolicyRule | null>;
}

export interface MingorExtensionHost {
  registerAuthProvider?(provider: AuthProvider): void;
  registerModelGateway?(gateway: ManagedModelGateway): void;
  registerSandboxDriver?(driver: RemoteSandboxDriver): void;
  registerThemeCatalog?(catalog: ThemeCatalogProvider): void;
  registerPolicyProvider?(policy: EnterprisePolicyProvider): void;
}

export interface MingorExtensionPlugin {
  readonly id: string;
  readonly version: string;
  activate(host: MingorExtensionHost): Promise<void> | void;
  deactivate?(): Promise<void> | void;
}

export class ExtensionRegistry implements MingorExtensionHost {
  public authProvider?: AuthProvider;
  public modelGateway?: ManagedModelGateway;
  public sandboxDriver?: RemoteSandboxDriver;
  public themeCatalog?: ThemeCatalogProvider;
  public policyProvider?: EnterprisePolicyProvider;

  registerAuthProvider(provider: AuthProvider): void {
    this.authProvider = provider;
  }

  registerModelGateway(gateway: ManagedModelGateway): void {
    this.modelGateway = gateway;
  }

  registerSandboxDriver(driver: RemoteSandboxDriver): void {
    this.sandboxDriver = driver;
  }

  registerThemeCatalog(catalog: ThemeCatalogProvider): void {
    this.themeCatalog = catalog;
  }

  registerPolicyProvider(policy: EnterprisePolicyProvider): void {
    this.policyProvider = policy;
  }
}
