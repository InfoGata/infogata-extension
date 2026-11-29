/**
 * Somewhere to show the user a page of ours (the consent prompt) or a site's
 * (a plugin's login), and to learn when they are done with it.
 *
 * Desktop browsers open a window. Firefox for Android has no `windows` API at
 * all -- `browser.windows` is undefined -- so there the page opens as a tab,
 * and closing that tab is the equivalent of closing the window. A phone shows
 * one tab at a time, so the tab replaces the app on screen; `returnTo` names
 * the tab to bring back once the surface is gone.
 */

export type PromptSurface = {
  /** The tab the page is loaded in. */
  tabId?: number;
  /** Calls `listener` once, when the user or the extension closes it. */
  onClosed: (listener: () => void) => () => void;
  /** Closes it. Already closed is not an error. */
  close: () => Promise<void>;
};

export type PromptSurfaceOptions = {
  url: string;
  /** A small, chromeless window on desktop; ignored where there are no windows. */
  popup?: { width: number; height: number };
  /** The tab to activate after the surface closes, where it opened as a tab. */
  returnTo?: number;
};

export const hasWindowsApi = (): boolean =>
  typeof (browser as any).windows?.create === "function";

const openWindow = async (
  options: PromptSurfaceOptions
): Promise<PromptSurface> => {
  const win = await browser.windows.create({
    url: options.url,
    ...(options.popup ? { type: "popup", ...options.popup } : {}),
  });
  const windowId = win?.id;
  const listeners = new Set<() => void>();

  // As in `openTab`: one listener, removed only after it has run.
  const onRemoved = (removedId: number) => {
    if (removedId !== windowId) return;
    browser.windows.onRemoved.removeListener(onRemoved);
    for (const listener of [...listeners]) listener();
    listeners.clear();
  };
  browser.windows.onRemoved.addListener(onRemoved);

  return {
    tabId: win?.tabs?.[0]?.id,
    onClosed: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close: async () => {
      if (windowId === undefined) return;
      await browser.windows.remove(windowId).catch(() => {});
    },
  };
};

const openTab = async (
  options: PromptSurfaceOptions
): Promise<PromptSurface> => {
  const tab = await browser.tabs.create({ url: options.url, active: true });
  const tabId = tab.id;
  const returnTo = options.returnTo;
  const listeners = new Set<() => void>();

  // One listener per tab, removed only after it has run: an event that drops a
  // listener while it is dispatching may skip the one registered after it.
  const onRemoved = (removedId: number) => {
    if (removedId !== tabId) return;
    browser.tabs.onRemoved.removeListener(onRemoved);
    for (const listener of [...listeners]) listener();
    listeners.clear();
    // Wherever the close came from, put the user back where they were.
    if (returnTo !== undefined) {
      browser.tabs.update(returnTo, { active: true }).catch(() => {});
    }
  };
  browser.tabs.onRemoved.addListener(onRemoved);

  return {
    tabId,
    onClosed: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close: async () => {
      if (tabId === undefined) return;
      await browser.tabs.remove(tabId).catch(() => {});
    },
  };
};

export const openPromptSurface = (
  options: PromptSurfaceOptions
): Promise<PromptSurface> =>
  hasWindowsApi() ? openWindow(options) : openTab(options);

/** The tab the user is looking at, to come back to after a surface closes. */
export const activeTabId = async (): Promise<number | undefined> => {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    return tab?.id;
  } catch {
    return undefined;
  }
};
