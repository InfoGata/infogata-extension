import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import background from "../entrypoints/background";
import { DEFAULT_ORIGIN_LIST } from "../src/defaultOrigins";
import { migrateOrigins } from "../src/origin-migration";

const V1_0_DEFAULTS = [
  "https://www.audiogata.com",
  "https://www.videogata.com",
  "https://www.readergata.com",
  "http://localhost:3000",
];

describe("migrateOrigins", () => {
  it("turns 1.0.0's defaults into the current ones", () => {
    expect(migrateOrigins("1.0.0", V1_0_DEFAULTS)?.sort()).toEqual(
      [...DEFAULT_ORIGIN_LIST].sort()
    );
  });

  it("keeps origins the user added on 1.0.0", () => {
    const migrated = migrateOrigins("1.0.0", [
      ...V1_0_DEFAULTS,
      "https://example.com",
    ]);
    expect(migrated).toContain("https://example.com");
    expect(migrated).not.toContain("http://localhost:3000");
  });

  it("does not duplicate SocialGata if the user already added it", () => {
    const migrated = migrateOrigins("1.0.0", [
      "https://www.socialgata.com",
      "http://localhost:3000",
    ]);
    expect(migrated).toEqual(["https://www.socialgata.com"]);
  });

  it("returns undefined when 1.0.0's list already matches", () => {
    expect(migrateOrigins("1.0.0", [...DEFAULT_ORIGIN_LIST])).toBeUndefined();
  });

  it("respects choices made on 1.1.0 or later", () => {
    // Someone who saw the current defaults and then removed SocialGata, or
    // added localhost for their own development, meant it.
    const chosen = ["https://www.audiogata.com", "http://localhost:3000"];
    for (const version of ["1.1.0", "1.6.2", "1.7.0", "2.0.0"]) {
      expect(migrateOrigins(version, chosen)).toBeUndefined();
    }
  });

  it("leaves the list alone without a usable previous version", () => {
    expect(migrateOrigins(undefined, V1_0_DEFAULTS)).toBeUndefined();
    expect(migrateOrigins("", V1_0_DEFAULTS)).toBeUndefined();
    expect(migrateOrigins("garbage", V1_0_DEFAULTS)).toBeUndefined();
  });
});

describe("onInstalled", () => {
  const flush = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  };

  const storedOrigins = async (): Promise<string[] | undefined> => {
    const { origins } = await fakeBrowser.storage.local.get(["origins"]);
    return typeof origins === "string" ? JSON.parse(origins) : undefined;
  };

  const install = async (details: Record<string, unknown>) => {
    background.main!();
    await (fakeBrowser.runtime.onInstalled as any).trigger(details);
    await flush();
  };

  beforeEach(() => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.tabs, "query").mockImplementation((async () => []) as any);
    // fake-browser has no in-memory ports or webRequest; nothing here uses
    // them, but the worker registers listeners on both at startup.
    (fakeBrowser.runtime.onConnect as any).addListener = vi.fn();
    for (const event of Object.values((fakeBrowser as any).webRequest)) {
      if (event && typeof event === "object" && "addListener" in event) {
        (event as any).addListener = vi.fn();
        (event as any).removeListener = vi.fn();
      }
    }
  });

  it("migrates a 1.0.0 install's stored origins on update", async () => {
    await fakeBrowser.storage.local.set({
      origins: JSON.stringify(V1_0_DEFAULTS),
    });
    await install({ reason: "update", previousVersion: "1.0.0" });
    expect((await storedOrigins())?.sort()).toEqual(
      [...DEFAULT_ORIGIN_LIST].sort()
    );
  });

  it("leaves a later install's origins untouched on update", async () => {
    const chosen = ["https://www.audiogata.com", "http://localhost:3000"];
    await fakeBrowser.storage.local.set({ origins: JSON.stringify(chosen) });
    await install({ reason: "update", previousVersion: "1.6.2" });
    expect(await storedOrigins()).toEqual(chosen);
  });

  it("writes the defaults on a fresh install", async () => {
    await install({ reason: "install" });
    expect(await storedOrigins()).toEqual(DEFAULT_ORIGIN_LIST);
  });
});
