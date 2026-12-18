import { urlMatchesPattern } from "./redirect-utils";
import { runPageScriptMv2 } from "./page-script";
import { credentialPatternHost, hostFromUrl } from "./credential-hosts";
import type { NetworkRequestOptions } from "./types";

/**
 * Requests a site will only answer when they come from one of its own pages.
 *
 * Some sites decide on where a request came from rather than on what it carries.
 * twstalker.com is the case that forced this: its Cloudflare rule keys on
 * `Sec-Fetch-Site`, so a fetch from this worker arrives as `none` and is
 * challenged, while the same fetch from a page on twstalker.com arrives as
 * `same-origin` and is served. `Sec-Fetch-*` is browser-controlled, and forcing
 * it (verified in Electron, where header rewriting is unrestricted) does deliver
 * the header but does not satisfy Cloudflare — it validates the real context.
 *
 * So the request has to genuinely come from a page on that site. A background
 * tab is parked on the origin and the fetch runs inside it.
 */

/** Managed challenges clear themselves; the tab just needs a moment. */
const CHALLENGE_TIMEOUT_MS = 90_000;
const CHALLENGE_POLL_MS = 1_000;
/** The page script has its own budget; a probe must never wait this long. */
const PAGE_SCRIPT_TIMEOUT_MS = 20_000;
const LOAD_TIMEOUT_MS = 30_000;

/** A parked tab is cheap to keep but not free; drop it once it goes unused. */
const IDLE_CLOSE_MS = 5 * 60_000;

export type PageContextResponse = {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
};

/**
 * Which host, if any, this request is asking to borrow a page on.
 *
 * Same shape as `credentialHostFor`: the patterns come from the page, so they
 * are a nomination and nothing more. A pattern has to name a real site and the
 * url has to be on it, otherwise a plugin could pass a bare wildcard and get a
 * script running on any origin it liked.
 */
export const pageContextHostFor = (
  input: string,
  options?: NetworkRequestOptions
): string | undefined => {
  const host = hostFromUrl(input);
  if (!host) return undefined;

  for (const pattern of options?.pageContextPatterns ?? []) {
    const patternHost = credentialPatternHost(pattern);
    if (
      patternHost &&
      patternHost === host &&
      urlMatchesPattern(input, pattern)
    ) {
      return host;
    }
  }
  return undefined;
};

/**
 * Injected functions are serialized by `executeScript`, so they close over
 * nothing and take everything as arguments. They also cannot be built with
 * `new Function`: the worker's CSP forbids it.
 */
const probeChallenge = (): boolean => {
  const title = document.title || "";
  // "Checking your browser" is Shield and Aragorn, "Checking you are not a bot"
  // r4fo's proof-of-work, both in front of Nitter instances. Aragorn wants a
  // click; waiting on it ends in the "complete it in the pinned tab" error
  // below, which is the right outcome for a check only a person can pass.
  if (
    /^(Just a moment|Attention Required|Verifying your browser|Checking your browser|Checking you are not a bot|Gandalf$)/i.test(
      title
    )
  ) {
    return true;
  }
  if (document.getElementById("challenge-error-text")) return true;
  if (document.getElementById("cf-challenge-running")) return true;
  // Anubis (lobste.rs): its proof-of-work page carries the challenge as JSON.
  if (document.getElementById("anubis_challenge")) return true;
  // Gandalf: a meta-refresh to /.gandalf/check, then a second step.
  if (document.getElementById("g-container")) return true;
  return typeof (window as unknown as { _cf_chl_opt?: unknown })._cf_chl_opt !==
    "undefined";
};

/**
 * `viaContent` is for a Firefox content script, whose own `fetch` goes out
 * under the extension principal; `content.fetch` is the page's.
 */
const runFetch = async (
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string },
  viaContent = false
) => {
  try {
    const request = { ...init, credentials: "include" as const };
    const response = viaContent
      ? await (globalThis as unknown as { content: Window }).content.fetch(url, request)
      : await fetch(url, request);
    return {
      status: response.status,
      statusText: response.statusText,
      headers: Object.fromEntries(response.headers.entries()),
      body: await response.text(),
    };
  } catch (e) {
    return { error: String(e && (e as Error).message ? (e as Error).message : e) };
  }
};

const waitForTabLoad = (tabId: number): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      browser.tabs.onUpdated.removeListener(listener);
      reject(new Error("Timed out loading the page-context tab"));
    }, LOAD_TIMEOUT_MS);

    const listener = (updatedTabId: number, info: { status?: string }) => {
      if (updatedTabId !== tabId || info.status !== "complete") return;
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(listener);
      resolve();
    };
    browser.tabs.onUpdated.addListener(listener);
  });

const isMv3 = import.meta.env.MANIFEST_VERSION === 3;

/**
 * Runs a function in the page's own context.
 *
 * MV3 injects the function directly. Firefox's MV2 has no `scripting` API and no
 * MAIN world, so the function is serialized and run as a <script> element by
 * `runPageScriptMv2` -- a content script's own `fetch` runs under the extension
 * principal, which is not the same-origin request this exists to make.
 */
const runInPage = async <T>(
  tabId: number,
  func: (...args: never[]) => T | Promise<T>,
  args: unknown[] = []
): Promise<T | undefined> => {
  if (isMv3) {
    // The scripting types pin `args` to the function's own parameter tuple,
    // which this helper is deliberately generic over.
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func,
      args,
    } as unknown as Parameters<typeof chrome.scripting.executeScript>[0]);
    return results[0]?.result as T | undefined;
  }

  // A content script's own `fetch` runs under the extension principal, which is
  // not the same-origin request this exists to make, so the function has to run
  // as the page. The site serves no CSP on its real pages, so the inline script
  // this uses is allowed.
  return await runPageScriptMv2<T>(tabId, {
    expression: `(${func.toString()}).apply(null, ${JSON.stringify(args)})`,
    timeoutMs: PAGE_SCRIPT_TIMEOUT_MS,
  });
};

/**
 * Runs a function in the tab's *isolated* content-script context.
 *
 * The bot check's own page ships a strict CSP (`default-src 'none'`), which
 * blocks the injected <script> element that `runInPage` relies on. The content
 * script is not subject to the page's CSP and can still read the DOM, which is
 * all the challenge probe needs — only the fetch has to be the page itself.
 */
const runInIsolated = async <T>(
  tabId: number,
  func: () => T
): Promise<T | undefined> => {
  if (isMv3) {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func,
    } as unknown as Parameters<typeof chrome.scripting.executeScript>[0]);
    return results[0]?.result as T | undefined;
  }
  const results = (await browser.tabs.executeScript(tabId, {
    code: `(${func.toString()})()`,
  })) as (T | undefined)[] | undefined;
  return results?.[0];
};

const waitForChallenge = async (
  tabId: number,
  origin: string
): Promise<void> => {
  const deadline = Date.now() + CHALLENGE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    let challenged: boolean;
    try {
      // `undefined` means the probe could not answer, which is not the same as
      // "cleared". Reading it as cleared sent the fetch straight into the check.
      challenged = (await runInIsolated<boolean>(tabId, probeChallenge)) !== false;
    } catch {
      // Navigating mid-probe throws; the next poll sees the new document.
      challenged = true;
    }
    if (!challenged) return;
    await new Promise((resolve) => setTimeout(resolve, CHALLENGE_POLL_MS));
  }

  // Fetching now would just scrape the interstitial. Some checks want a click,
  // and the tab is pinned and in the background, so say where it is.
  throw new Error(
    `${origin} is still showing a verification check. Open the pinned ` +
      `"Loading for InfoGata" tab and complete it, then try again.`
  );
};

/** Origin -> the tab parked on it. */
const parkedTabs = new Map<string, number>();

/**
 * The parked tabs this extension opened. A tab the user already had open on the
 * site is borrowed, never navigated or closed.
 */
const ownedTabs = new Set<number>();

/** Whether this is a tab parked here, which must stay on its site. */
export const isPageContextTab = (tabId: number): boolean =>
  ownedTabs.has(tabId);

const tabIsUsable = async (tabId: number, origin: string): Promise<boolean> => {
  try {
    const tab = await browser.tabs.get(tabId);
    return !!tab.url?.startsWith(origin) && !tab.discarded;
  } catch {
    return false;
  }
};

const ensureTab = async (origin: string): Promise<number> => {
  const existing = parkedTabs.get(origin);
  if (existing !== undefined && (await tabIsUsable(existing, origin))) {
    return existing;
  }

  // Reuse a tab the user already has open on the site before making one.
  const open = await browser.tabs.query({ url: `${origin}/*` });
  const reusable = open.find((tab) => tab.id !== undefined && !tab.discarded);
  if (reusable?.id !== undefined) {
    parkedTabs.set(origin, reusable.id);
    return reusable.id;
  }

  return await openTab(origin, origin);
};

/**
 * Sends the tab to `url` from inside the page, the way following a link would.
 *
 * lobste.rs answers a /search request with no Referer with an empty 403, which
 * the browser shows as its own error page, and a tab created or updated on a
 * url carries none. Navigating from one of the site's own pages sends it.
 */
const navigateInPage = async (tabId: number, url: string) => {
  const navigate = (target: string) => {
    location.href = target;
  };
  if (isMv3) {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: navigate,
      args: [url],
    });
    return;
  }
  await browser.tabs.executeScript(tabId, {
    code: `(${navigate.toString()})(${JSON.stringify(url)})`,
  });
};

/**
 * Opens a tab of our own on `url` and waits for the site's bot check to clear.
 *
 * Usually `url` is just the origin. A check that guards only some paths (Anubis
 * on lobste.rs/search) never runs there, so the tab has to load the guarded url
 * itself to earn the cookie the in-page fetch then carries. It gets there from
 * the origin's own page; see `navigateInPage`.
 */
const openTab = async (origin: string, url: string): Promise<number> => {
  // Inactive so it never takes focus -- the bot check completes in a background
  // tab -- and pinned, so it sits at the far left as a favicon rather than a
  // full tab the user did not open. A browser extension cannot create an
  // invisible tab, and the site refuses to be framed, so some surface is
  // unavoidable here; the desktop and mobile builds have none.
  // Firefox for Android has no pinned tabs; if it refuses the property rather
  // than ignoring it, an unpinned background tab is the next best thing.
  const tab = await browser.tabs
    .create({ url: origin, active: false, pinned: true })
    .catch(() => browser.tabs.create({ url: origin, active: false }));
  if (tab.id === undefined) {
    throw new Error("Could not open a page-context tab");
  }
  parkedTabs.set(origin, tab.id);
  ownedTabs.add(tab.id);
  await waitForTabLoad(tab.id);
  if (url !== origin) {
    // Listening before navigating, so a fast load can't complete unseen.
    const loaded = waitForTabLoad(tab.id);
    await navigateInPage(tab.id, url);
    await loaded;
  }
  await waitForChallenge(tab.id, origin);
  await labelTab(tab.id);
  return tab.id;
};

/**
 * Retitles the parked tab. A tab the user did not open, showing a site they may
 * not recognise, is the confusing part -- saying who opened it and why costs one
 * injection and makes it legible.
 */
const labelTab = async (tabId: number) => {
  try {
    await runInPage(tabId, () => {
      document.title = "Loading for InfoGata";
    });
  } catch {
    // Cosmetic only; a failure here must not fail the request.
  }
};

/** Origin -> timer that closes its parked tab once requests stop. */
const idleTimers = new Map<string, ReturnType<typeof setTimeout>>();

const scheduleIdleClose = (origin: string) => {
  const existing = idleTimers.get(origin);
  if (existing) clearTimeout(existing);
  idleTimers.set(
    origin,
    setTimeout(() => {
      idleTimers.delete(origin);
      void closePageContext(origin);
    }, IDLE_CLOSE_MS)
  );
};

export const closePageContext = async (origin: string) => {
  const tabId = parkedTabs.get(origin);
  parkedTabs.delete(origin);
  if (tabId === undefined || !ownedTabs.delete(tabId)) return;
  try {
    await browser.tabs.remove(tabId);
  } catch {
    // Already gone.
  }
};

const looksChallenged = (response: PageContextResponse): boolean =>
  (response.status === 403 || response.status === 503) &&
  /Just a moment|cf_chl|Attention Required|Verifying your browser/i.test(
    response.body.slice(0, 4000)
  );

/**
 * Anubis answers a challenged request with its proof-of-work page, as a 200 on
 * lobste.rs. The page has to be loaded to be solved; a fetch never solves it.
 */
export const looksAnubisChallenged = (response: PageContextResponse): boolean =>
  response.body.includes('id="anubis_challenge"');

/**
 * Bot checks in front of Nitter instances, which answer a challenged fetch with
 * their interstitial (Gandalf and r4fo as a 200, Shield as a 403). Like Anubis,
 * a fetch never solves them: the page has to load and run its own script.
 */
const interstitialMarkers = [
  "/.gandalf/", // Gandalf
  "/__shield/", // Shield
  "/.well-known/r4fo-check/", // r4fo's proof-of-work
];

export const looksInterstitialChallenged = (
  response: PageContextResponse
): boolean => {
  if (looksAnubisChallenged(response)) return true;
  const head = response.body.slice(0, 4000);
  return interstitialMarkers.some((marker) => head.includes(marker));
};

const fetchInTab = async (
  tabId: number,
  url: string,
  init?: RequestInit
): Promise<PageContextResponse | { error: string } | undefined> => {
  const headers =
    init?.headers && !(init.headers instanceof Headers)
      ? (init.headers as Record<string, string>)
      : init?.headers instanceof Headers
        ? Object.fromEntries(init.headers.entries())
        : undefined;

  const pageInit = {
    method: init?.method,
    headers,
    body: typeof init?.body === "string" ? init.body : undefined,
  };
  let result: PageContextResponse | { error: string } | undefined;
  try {
    result = await runInPage<PageContextResponse | { error: string }>(
      tabId,
      runFetch as (...args: never[]) => Promise<PageContextResponse | { error: string }>,
      [url, pageInit]
    );
  } catch (e) {
    // The tab is on the browser's own error page ("Frame with ID 0 is showing
    // error page"), or went away. An error result lets the caller reload it.
    return { error: String((e as Error)?.message ?? e) };
  }
  if (result !== undefined || isMv3) return result;
  return await contentFetchMv2(tabId, url, pageInit);
};

/**
 * Firefox's fallback when the page's CSP blocks the injected script (lobste.rs
 * allows only `script-src 'self'`). `content.fetch` in a content script goes
 * out as the page -- its origin, its cookies -- which is all the request needs.
 */
const contentFetchMv2 = async (
  tabId: number,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string }
): Promise<PageContextResponse | { error: string } | undefined> => {
  const code = `(${runFetch.toString()}).apply(null, ${JSON.stringify([url, init, true])})`;
  const results = (await browser.tabs.executeScript(tabId, { code })) as
    | (PageContextResponse | { error: string } | undefined)[]
    | undefined;
  return results?.[0];
};

/** Runs the request inside a page on its own origin. */
export const pageContextFetch = async (
  url: string,
  init?: RequestInit
): Promise<PageContextResponse> => {
  const origin = new URL(url).origin;
  let tabId = await ensureTab(origin);
  let result = await fetchInTab(tabId, url, init);

  // Clearance expires and the parked tab starts collecting interstitials.
  // Reloading re-runs the check the way the first load did.
  if (result && !("error" in result) && looksChallenged(result)) {
    await closePageContext(origin);
    tabId = await ensureTab(origin);
    result = await fetchInTab(tabId, url, init);
  }

  // Anubis guards paths, not the origin, so the tab loads the guarded url and
  // solves the check there. The same load rescues a fetch the parked page's
  // CSP refused: lobste.rs serves `connect-src 'none'` on its cached pages,
  // the origin's landing page among them, but not on /search. It also re-earns
  // a Nitter bot check's cookie once it lapses (Gandalf's lasted about two
  // days). Only a GET can be replayed as a navigation.
  const method = (init?.method ?? "GET").toUpperCase();
  if (
    method === "GET" &&
    (!result || "error" in result || looksInterstitialChallenged(result))
  ) {
    await closePageContext(origin);
    tabId = await openTab(origin, url);
    result = await fetchInTab(tabId, url, init);
  }

  scheduleIdleClose(origin);

  if (!result) throw new Error(`No response from the page-context tab`);
  if ("error" in result) {
    throw new Error(`Page-context request to ${url} failed: ${result.error}`);
  }
  return result;
};
