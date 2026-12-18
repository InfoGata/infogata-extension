import {
  buildRedirectUrl,
  findActiveMatchingRules,
  findMatchingRule,
  getRuleKey,
  resolvePatternRedirect,
  ruleMatchesUrl,
  urlMatchesPattern,
} from "./redirect-utils";
import type { RedirectPreferences, SiteRedirectRule } from "./types";

/**
 * Opening a matching page in its app without being asked, for the rules the
 * user turned that on for.
 *
 * The hard part is the original link in the app: following it has to show the
 * site, not bounce straight back. The browser says which page started a
 * navigation, `noreferrer` or not, so a page the rule's own app opened is left
 * alone, and so is the rest of that tab's life on the site.
 */

/** What is remembered about one tab. */
export type AutoRedirectTab = {
  /** Rules that no longer apply here: the user asked for the original. */
  exemptRuleKeys: string[];
  /** Urls already sent to an app from this tab, so Back reaches the original. */
  redirected: { url: string; requestId: string }[];
};

export type Navigation = {
  url: string;
  /** One navigation may be reported more than once, e.g. across a redirect. */
  requestId: string;
  /** What started it; undefined for a typed url, a bookmark, Back or reload. */
  initiator?: string;
};

export type AutoRedirectDecision = {
  /** Where to send the tab, if anywhere. */
  redirectTo?: string;
  /** The tab's new state, when it changed. */
  tab?: AutoRedirectTab;
};

const MAX_REMEMBERED_URLS = 20;

const parseUrl = (url: string): URL | undefined => {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
};

/**
 * Plugins run in frames on subdomains of their app
 * (`<id>.socialgata.com` for `www.socialgata.com`), and a link in one of those
 * is a link in the app.
 */
export const isFromApp = (initiator: URL, appOrigin: string): boolean => {
  const app = parseUrl(appOrigin);
  if (!app) return false;
  if (initiator.origin === app.origin) return true;
  const base = app.host.replace(/^www\./, "");
  return (
    initiator.protocol === app.protocol &&
    (initiator.host === base || initiator.host.endsWith(`.${base}`))
  );
};

/** Chrome gives only the initiator's origin, so this compares sites, not pages. */
const isFromRulesSite = (initiator: URL, rule: SiteRedirectRule): boolean =>
  rule.siteMatchPatterns.some((pattern) =>
    urlMatchesPattern(`${initiator.origin}/`, pattern)
  );

/**
 * Whether the rule has somewhere particular to send `url`: a page the plugin
 * has an address for, or the site's front page, whose counterpart is the
 * plugin's own. Any other page the site-wide patterns match (settings, say)
 * would be replaced with a front page nobody asked for.
 */
const hasCounterpart = (url: string, rule: SiteRedirectRule): boolean =>
  parseUrl(url)?.pathname === "/" ||
  resolvePatternRedirect(url, rule) !== undefined;

/** Whether opening automatically could ever do anything for this rule. */
export const canAutoRedirect = (rule: SiteRedirectRule): boolean =>
  !!rule.patternRedirects?.length ||
  rule.siteMatchPatterns.some((pattern) => /^[^/]+:\/\/[^/]+\/\*?$/.test(pattern));

const exempt = (
  tab: AutoRedirectTab | undefined,
  rules: SiteRedirectRule[]
): AutoRedirectTab => ({
  exemptRuleKeys: [
    ...new Set([...(tab?.exemptRuleKeys ?? []), ...rules.map(getRuleKey)]),
  ],
  redirected: tab?.redirected ?? [],
});

export const decideAutoRedirect = (
  navigation: Navigation,
  tab: AutoRedirectTab | undefined,
  rules: SiteRedirectRule[],
  preferences: RedirectPreferences
): AutoRedirectDecision => {
  const { url, requestId } = navigation;
  const autoKeys = preferences.autoRedirectRuleKeys ?? [];
  if (autoKeys.length === 0) return {};

  const candidates = findActiveMatchingRules(url, rules, preferences).filter(
    (rule) => autoKeys.includes(getRuleKey(rule))
  );
  if (candidates.length === 0) return {};

  if (navigation.initiator !== undefined) {
    const initiator = parseUrl(navigation.initiator);
    // A sandboxed frame has no origin to report ("null", or a nullprincipal url
    // on Firefox). It may be an app's, so leave the page where it is.
    if (!initiator || !/^https?:$/.test(initiator.protocol)) return {};

    // Every rule, not just the automatic ones: the app the link was clicked in
    // may handle this site without being the one that opens it by itself.
    const fromAppOfThisSite = rules.some(
      (rule) => ruleMatchesUrl(url, rule) && isFromApp(initiator, rule.appOrigin)
    );
    if (fromAppOfThisSite) return { tab: exempt(tab, candidates) };

    if (
      initiator.host === parseUrl(url)?.host ||
      candidates.some((rule) => isFromRulesSite(initiator, rule))
    ) {
      return {};
    }
  }

  if (
    candidates.some((rule) => tab?.exemptRuleKeys.includes(getRuleKey(rule)))
  ) {
    return {};
  }

  const earlier = tab?.redirected.find((entry) => entry.url === url);
  if (earlier) {
    // The same url in the same tab again is Back, or asking a second time.
    return earlier.requestId === requestId
      ? {}
      : { tab: exempt(tab, candidates) };
  }

  const withCounterpart = candidates.filter((rule) => hasCounterpart(url, rule));
  const rule = findMatchingRule(url, withCounterpart, preferences);
  if (!rule) return {};
  const redirectTo = buildRedirectUrl(url, rule);
  // `buildRedirectUrl`'s fallbacks for a path or origin it refused.
  if (redirectTo === "about:blank" || redirectTo === rule.appOrigin) return {};

  return {
    redirectTo,
    tab: {
      exemptRuleKeys: tab?.exemptRuleKeys ?? [],
      redirected: [...(tab?.redirected ?? []), { url, requestId }].slice(
        -MAX_REMEMBERED_URLS
      ),
    },
  };
};

const TABS_KEY = "autoRedirectTabs";

/**
 * Per-tab state, in `storage.session` because a service worker forgets its
 * variables when it idles. That storage is in memory and gone with the browser.
 */
export const createAutoRedirectTabs = () => {
  let tabs: Record<string, AutoRedirectTab> = {};

  const save = async () => {
    try {
      await browser.storage.session.set({ [TABS_KEY]: tabs });
    } catch (e) {
      console.warn("[InfoGata] Unable to remember redirected tabs:", e);
    }
  };

  return {
    load: async () => {
      try {
        const items = await browser.storage.session.get(TABS_KEY);
        tabs = (items[TABS_KEY] as typeof tabs | undefined) ?? {};
      } catch {
        // Without it the state just lasts as long as the worker.
      }
    },
    get: (tabId: number): AutoRedirectTab | undefined => tabs[tabId],
    set: (tabId: number, tab: AutoRedirectTab) => {
      tabs[tabId] = tab;
      return save();
    },
    remove: async (tabId: number) => {
      if (!tabs[tabId]) return;
      delete tabs[tabId];
      await save();
    },
  };
};
