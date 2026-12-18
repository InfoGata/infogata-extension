import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import background from "../entrypoints/background";
import {
  canAutoRedirect,
  decideAutoRedirect,
  isFromApp,
  type AutoRedirectTab,
  type Navigation,
} from "../src/auto-redirect";
import type { RedirectPreferences, SiteRedirectRule } from "../src/types";

const SOCIAL = "https://www.socialgata.com";
const VIDEO = "https://www.videogata.com";
const AUDIO = "https://www.audiogata.com";

const reddit: SiteRedirectRule = {
  pluginId: "reddit",
  pluginName: "Reddit",
  appName: "SocialGata",
  appOrigin: SOCIAL,
  siteMatchPatterns: ["https://www.reddit.com/*", "https://old.reddit.com/*"],
  redirectPath: "/s/reddit/feed",
  patternRedirects: [
    {
      pattern: "https://*.reddit.com/r/:community{/*}?",
      redirectPath: "/s/reddit/c/:community",
    },
  ],
};
const youtube: SiteRedirectRule = {
  pluginId: "youtube",
  pluginName: "YouTube",
  appName: "VideoGata",
  appOrigin: VIDEO,
  siteMatchPatterns: ["https://www.youtube.com/*"],
  redirectPath: "/s/youtube",
  patternRedirects: [
    {
      pattern: "https://www.youtube.com/watch?v=:id",
      redirectPath: "/s/youtube/videos/:id",
    },
  ],
};
/** Handles YouTube too, but only as a whole site, as AudioGata does. */
const youtubeAudio: SiteRedirectRule = {
  ...youtube,
  pluginId: "youtube-audio",
  appOrigin: AUDIO,
  patternRedirects: undefined,
};

const rules = [reddit, youtube, youtubeAudio];
const REDDIT_KEY = `${SOCIAL}::reddit`;
const preferences: RedirectPreferences = {
  globalEnabled: true,
  dismissedRuleKeys: [],
  autoRedirectRuleKeys: [REDDIT_KEY, `${VIDEO}::youtube`],
};

const FIREFOX = "https://www.reddit.com/r/firefox";
const IN_APP = `${SOCIAL}/s/reddit/c/firefox`;
const WATCH = "https://www.youtube.com/watch?v=abc";

const decide = (
  navigation: Partial<Navigation>,
  tab?: AutoRedirectTab,
  prefs = preferences
) =>
  decideAutoRedirect(
    { url: FIREFOX, requestId: "1", ...navigation },
    tab,
    rules,
    prefs
  );

describe("decideAutoRedirect", () => {
  it("opens a typed url, or a link from elsewhere, in the app", () => {
    expect(decide({}).redirectTo).toBe(IN_APP);
    expect(decide({ initiator: "https://www.google.com" }).redirectTo).toBe(
      IN_APP
    );
  });

  it.each([
    ["not turned on", { ...preferences, autoRedirectRuleKeys: undefined }],
    ["redirects are off", { ...preferences, globalEnabled: false }],
    ["disabled", { ...preferences, dismissedRuleKeys: [REDDIT_KEY] }],
  ])("does nothing when the rule is %s", (_, prefs) => {
    expect(decide({}, undefined, prefs)).toEqual({});
  });

  it.each(["https://www.reddit.com/", "https://old.reddit.com/?rdt=123"])(
    "opens the plugin's front page for the site's (%s)",
    (url) => {
      expect(decide({ url }).redirectTo).toBe(`${SOCIAL}/s/reddit/feed`);
      expect(decide({ url, initiator: SOCIAL }).redirectTo).toBeUndefined();
    }
  );

  it("leaves other pages only the whole-site pattern matches", () => {
    expect(decide({ url: "https://www.reddit.com/settings" })).toEqual({});
  });

  it("knows which rules could ever open anything", () => {
    expect(canAutoRedirect(reddit)).toBe(true);
    expect(canAutoRedirect(youtubeAudio)).toBe(true);
    expect(
      canAutoRedirect({
        ...youtubeAudio,
        siteMatchPatterns: ["*://archive.org/details/*"],
      })
    ).toBe(false);
  });

  it.each([SOCIAL, `${SOCIAL}/s/reddit/c/firefox`, "https://abc.socialgata.com"])(
    "shows the original when followed from the app (%s), and keeps the tab there",
    (initiator) => {
      const { redirectTo, tab } = decide({ initiator });
      expect(redirectTo).toBeUndefined();
      // A reload, and coming back from a sign-in on another site.
      expect(decide({ requestId: "2" }, tab).redirectTo).toBeUndefined();
      expect(
        decide({ initiator: "https://accounts.google.com" }, tab).redirectTo
      ).toBeUndefined();
      // Another site in the same tab is a different matter.
      expect(decide({ url: WATCH }, tab).redirectTo).toBeDefined();
    }
  );

  it("opens a link from one app in another that handles the site", () => {
    expect(decide({ url: WATCH, initiator: SOCIAL }).redirectTo).toBe(
      `${VIDEO}/s/youtube/videos/abc`
    );
  });

  it("counts the original link of an app that handles the site itself", () => {
    expect(
      decide({ url: WATCH, initiator: AUDIO }).redirectTo
    ).toBeUndefined();
  });

  it("leaves links within the site alone", () => {
    for (const initiator of ["https://www.reddit.com", "https://old.reddit.com"])
      expect(decide({ initiator })).toEqual({});
  });

  it.each(["null", "moz-nullprincipal:{1234}"])(
    "leaves a page opened by a frame with no origin (%s)",
    (initiator) => expect(decide({ initiator })).toEqual({})
  );

  it("lets Back reach the original", () => {
    const { tab } = decide({});
    // The same navigation reported twice is not a second visit.
    expect(decide({}, tab)).toEqual({});

    const back = decide({ requestId: "2" }, tab);
    expect(back.redirectTo).toBeUndefined();
    expect(decide({ requestId: "3" }, back.tab).redirectTo).toBeUndefined();
  });
});

it("isFromApp does not take a lookalike host for the app", () => {
  expect(isFromApp(new URL("https://evilsocialgata.com"), SOCIAL)).toBe(false);
  expect(isFromApp(new URL("http://www.socialgata.com"), SOCIAL)).toBe(false);
  expect(
    isFromApp(new URL("http://abc.localhost:3000"), "http://localhost:3000")
  ).toBe(true);
});

describe("the background worker", () => {
  let navigate: (details: Record<string, unknown>) => void;
  const update = vi.fn(async () => ({}));
  const flush = () => new Promise((r) => setTimeout(r, 20));

  const start = async (origins: string[]) => {
    await fakeBrowser.storage.local.set({
      origins: JSON.stringify(origins),
      redirectRules: JSON.stringify(rules),
      redirectPreferences: JSON.stringify(preferences),
    });
    background.main!();
  };

  beforeEach(() => {
    fakeBrowser.reset();
    update.mockClear();
    const { webRequest } = fakeBrowser as any;
    webRequest.onBeforeSendHeaders.addListener = vi.fn();
    webRequest.onBeforeRequest.addListener = (listener: any) => {
      navigate = (details) =>
        listener({
          tabId: 7,
          method: "GET",
          requestId: "1",
          url: FIREFOX,
          ...details,
        });
    };
    (fakeBrowser.runtime.onConnect as any).addListener = vi.fn();
    vi.spyOn(fakeBrowser.tabs, "update").mockImplementation(update as any);
  });

  it("redirects a navigation that is what woke the worker", async () => {
    await start([SOCIAL]);
    navigate({});
    await flush();
    expect(update).toHaveBeenCalledExactlyOnceWith(7, { url: IN_APP });
  });

  it("remembers an original's tab after the worker restarts", async () => {
    await start([SOCIAL]);
    navigate({ originUrl: `${SOCIAL}/s/reddit` });
    await flush();

    background.main!();
    navigate({ requestId: "2" });
    await flush();
    expect(update).not.toHaveBeenCalled();
  });

  it("ignores its own navigations, prerenders, posts and removed apps", async () => {
    await start([SOCIAL]);
    navigate({ initiator: fakeBrowser.runtime.getURL("/").slice(0, -1) });
    navigate({ documentLifecycle: "prerender" });
    navigate({ method: "POST" });
    navigate({ url: WATCH });
    await flush();
    expect(update).not.toHaveBeenCalled();
  });
});
