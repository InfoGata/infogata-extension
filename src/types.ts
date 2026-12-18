export type BackgroundOpenLogin = {
  type: "open-login";
  auth: ManifestAuthentication;
  pluginId: string;
};

export type BackgroundExecuteHook = {
  type: "execute-hook";
};

export interface SerializableRequestInit {
  headers?: HeadersInit;
  mode?: RequestMode;
  method?: string;
  credentials?: RequestCredentials;
  body?: string;
  bodyIsBase64?: boolean;
}

export type BackgroundNetworkRequest = {
  type: "network-request";
  input: string;
  init?: SerializableRequestInit;
  options?: NetworkRequestOptions;
};

export type BackgroundMessage =
  | BackgroundExecuteHook
  | BackgroundNetworkRequest
  | BackgroundOpenLogin
  | BackgroundRegisterRedirects
  | BackgroundDismissRedirect
  | BackgroundGetRedirectRules
  | BackgroundSetRedirectEnabled
  | BackgroundUndismissRedirect
  | BackgroundDeleteRedirect
  | BackgroundSetDefaultRedirectOrigin
  | BackgroundSetAutoRedirect
  | BackgroundConsentDecision
  | BackgroundGetCredentialHosts
  | BackgroundRevokeCredentialHost
  | BackgroundMintPoToken
  | BackgroundPoMinterFrame;

/** Sent by the minter frame on MV2 so the background learns its frame id. */
export type BackgroundPoMinterFrame = {
  type: "po-minter-frame";
};

export type BackgroundMintPoToken = {
  type: "mint-po-token";
  origin: string;
  contentBinding: string;
  overrides?: unknown;
};

/** The background's answer to a mint: a token, or why there is none. */
export type MintPoTokenResult = { token: string } | { error: RequestFailure };

/** Why the user is being asked to hand a plugin their login for a host. */
export type ConsentKind = "request" | "login" | "page-context";

export type BackgroundConsentDecision = {
  type: "consent-decision";
  id: string;
  allowed: boolean;
  hosts: string[];
};

export type BackgroundGetCredentialHosts = {
  type: "get-credential-hosts";
};

export type BackgroundRevokeCredentialHost = {
  type: "revoke-credential-host";
  host: string;
};

export type HookRequest = {
  type: "infogata-extension-request";
  input: string;
  init?: SerializableRequestInit;
  uid: number;
  options?: NetworkRequestOptions;
};

export type HookOpenLogin = {
  type: "infogata-extension-openlogin-hook";
  auth: ManifestAuthentication;
  pluginId: string;
};

export type HookGetVersion = {
  type: "infogata-extension-getversion-hook";
  uid: number;
};

export type HookMintPoToken = {
  type: "infogata-extension-mint-po-token-hook";
  origin: string;
  contentBinding: string;
  overrides?: unknown;
  uid: number;
};

/** The page gave up on a request; the content script stops its download. */
export type HookAbortRequest = {
  type: "infogata-extension-abort";
  uid: number;
};

export type HookMessage =
  | HookRequest
  | HookAbortRequest
  | HookOpenLogin
  | HookGetVersion
  | HookRegisterRedirects
  | HookMintPoToken;

export type ContentResponse = {
  type: "infogata-extension-response";
  result?: NetworkRequest;
  /**
   * Set when the request never produced a response. Without it the page has no
   * way to tell a failure from a message that simply never arrived, and its
   * promise stays pending forever.
   */
  error?: RequestFailure;
  uid: number;
};

/** How much of a request's response body has arrived so far. */
export type ContentProgress = {
  type: "infogata-extension-progress";
  uid: number;
  loaded: number;
  /** Absent when the server didn't say, or the body is compressed. */
  total?: number;
};

export interface RequestFailure {
  message: string;
  name?: string;
}

export type ContentGetVersion = {
  type: "infogata-extension-getversion-content";
  result: string;
  uid: number;
};

export type ContentNotifyLogin = {
  type: "infogata-extension-notify-login";
  pluginId: string;
  headers: Record<string, string>;
  domainHeaders: Record<string, Record<string, string>>;
};

export type ContentMintPoToken = {
  type: "infogata-extension-mint-po-token-content";
  token?: string;
  error?: RequestFailure;
  uid: number;
};

export type ContentMessage =
  | ContentResponse
  | ContentProgress
  | ContentGetVersion
  | ContentNotifyLogin
  | ContentMintPoToken;

export type NotifyLogin = {
  type: "notify-login";
  pluginId: string;
  headers: Record<string, string>;
  domainHeaders: Record<string, Record<string, string>>;
};

/** Adds the hidden minter frame; answers whether it loaded. */
export type CreatePoFrame = {
  type: "create-po-frame";
  url: string;
};

export type RemovePoFrame = {
  type: "remove-po-frame";
};

export type TabMessage = NotifyLogin | CreatePoFrame | RemovePoFrame;

export type LoginMessage = LoginButtonMessage;

export type LoginButtonMessage = {
  type: "login-button";
  selector: string;
};

export interface SharedRequest {
  headers: Record<string, string>;
  status: number;
  statusText: string;
  url: string;
}

export interface HandleRequestResponse extends SharedRequest {
  base64: string | ArrayBuffer | null;
}

/** What the background worker answers a `network-request` with. */
export type HandleRequestResult =
  | HandleRequestResponse
  | { error: RequestFailure };

export interface NetworkRequest extends SharedRequest {
  body: Blob | ArrayBuffer | null;
}

/** Reported to `onProgress` as a response body arrives. */
export interface NetworkRequestProgress {
  loaded: number;
  /** Absent when the server didn't say, or the body is compressed. */
  total?: number;
}

/**
 * What a page may pass to `InfoGata.networkRequest`. `onProgress` stays in the
 * page: a function can't be posted to the content script.
 */
export interface PageNetworkRequestOptions extends NetworkRequestOptions {
  onProgress?: (progress: NetworkRequestProgress) => void;
}

export interface NetworkRequestOptions {
  auth?: ManifestAuthentication;
  /**
   * The plugin's declared siteMatch patterns. These *nominate* a host for
   * credentialed access; they do not grant it. The background worker rejects
   * patterns with a wildcard host, and asks the user before sending cookies to
   * any host it has no stored decision for. See `src/credential-hosts.ts`.
   */
  siteMatchPatterns?: string[];
  /**
   * The plugin's declared `pageContextRequests` patterns. A matching request is
   * issued from a page on the target site rather than from this worker, for
   * sites that answer on where a request came from rather than on its headers.
   * Like `siteMatchPatterns`, a pattern is only a nomination: it must name a
   * concrete host and the url must be on it.
   */
  pageContextPatterns?: string[];
}

export interface ManifestAuthentication {
  loginUrl: string;
  cookiesToFind?: string[];
  loginButton?: string;
  headersToFind?: string[];
  completionUrl?: string;
  domainHeadersToFind?: Record<string, string[]>;
}

export interface LoginTab {
  /** The tab the login page is loaded in, in its own window where there are windows. */
  windowTabId: number;
  senderTab: Browser.tabs.Tab;
  auth: ManifestAuthentication;
  foundCookies: boolean;
  foundHeaders: boolean;
  foundDomainHeaders: boolean;
  foundCompletionUrl: boolean;
  pluginId: string;
  headers: Record<string, string>;
  domainHeaders: Record<string, Record<string, string>>;
}

export interface ExecuteScriptOptions {
  world?: chrome.scripting.ExecutionWorld;
  file: string;
}

export interface RedirectPatternRule {
  pattern: string;
  redirectPath: string;
}

export interface SiteRedirectRule {
  pluginId: string;
  pluginName: string;
  appName: string;
  appOrigin: string;
  siteMatchPatterns: string[];
  redirectPath: string;
  patternRedirects?: RedirectPatternRule[];
}

export interface RedirectPreferences {
  globalEnabled: boolean;
  dismissedRuleKeys: string[];
  defaultOrigins?: Record<string, string>; // pluginId -> chosen appOrigin
  /** Rules whose pages open in the app without asking. Off unless listed. */
  autoRedirectRuleKeys?: string[];
}

export type HookRegisterRedirects = {
  type: "infogata-extension-register-redirects";
  rules: SiteRedirectRule[];
};

export type BackgroundRegisterRedirects = {
  type: "register-redirects";
  rules: SiteRedirectRule[];
};

export type BackgroundDismissRedirect = {
  type: "dismiss-redirect";
  ruleKey: string;
};

export type BackgroundGetRedirectRules = {
  type: "get-redirect-rules";
};

export type BackgroundSetRedirectEnabled = {
  type: "set-redirect-enabled";
  enabled: boolean;
};

export type BackgroundUndismissRedirect = {
  type: "undismiss-redirect";
  ruleKey: string;
};

export type BackgroundDeleteRedirect = {
  type: "delete-redirect";
  ruleKey: string;
};

export type BackgroundSetAutoRedirect = {
  type: "set-auto-redirect";
  ruleKey: string;
  enabled: boolean;
};

export type BackgroundSetDefaultRedirectOrigin = {
  type: "set-default-redirect-origin";
  pluginId: string;
  appOrigin: string;
};
