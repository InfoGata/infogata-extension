# Changelog

Notable changes to the InfoGata Extension. Dates are the release tag's date.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
this project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.9.0] — 2026-12-17

### Added

- **Matching pages can open in their app automatically.** Each site redirect in
  the popup has an "Open automatically" checkbox, off by default. Following a
  link to the original page from the app still opens the site, and that tab then
  stays on it; so does going Back to a page that was redirected. A site's
  front page opens the plugin's, and pages the plugin has an address for open
  there; any other page on the site is left alone. On Chrome,
  a page served by the site's own service worker is not redirected.

### Fixed

- The popup could show no site redirects if opening it was what woke the
  background worker.

## [1.8.1] — 2026-11-30

### Fixed

- **The popup and consent prompt are readable on Firefox for Android.**
  Neither page declared a viewport, so Android laid them out at desktop width
  and shrank them to fit; the popup also kept the desktop panel's fixed size,
  leaving a clipped box in one corner of the screen. Both pages now declare a
  viewport, and on Android the popup fills the screen and scrolls. Desktop is
  unchanged.

## [1.8.0] — 2026-11-28

### Added

- **Firefox for Android.** The extension now declares Android support (Firefox
  142 or later). Android has no `windows` API, and the background script used
  it at startup, so on Android the extension would install and then do nothing.
  The consent prompt and a plugin's login now open as tabs there, and closing
  one returns to the app's tab. Closing the prompt without answering is still a
  refusal. YouTube's token frame asks for the desktop page (`app=desktop`),
  because for a phone YouTube otherwise redirects it to `m.youtube.com`, where
  the frame was blocked and playback stopped after about a minute. Desktop is
  unchanged.

## [1.7.1] — 2026-11-28

### Fixed

- **Updating from 1.0.x now brings the authorized apps up to date.** Default
  origins were only written on install, so an install that started on 1.0.x
  kept that version's list: SocialGata was never authorized, and
  `http://localhost:3000` -- a 1.0.0 default, dropped in 1.1.0 -- still was,
  handing the extension's API to any local server on that port. An update from
  1.0.x now adds SocialGata and removes that localhost entry, keeping any origin
  the user added. Updates from 1.1.0 or later are untouched, so a choice made
  against the current defaults stays made.

## [1.7.0] — 2026-11-24

### Added

- **Logins that end on a different host than they start.** A plugin's
  `completionUrl` host is now one of its login's own hosts, alongside its
  `loginUrl`'s: it is named in the login's consent prompt, the login window
  watches it, and the plugin's requests may carry cookies to it afterwards.
  Sites whose sign-in is a separate service need this -- Humble Bundle signs in
  on `auth.humblebundle.com` and returns to `www.humblebundle.com`. Before,
  the window never saw such a login finish, and requests to the site went out
  without the login.

## [1.6.2] — 2026-11-12

### Changed

- **Firefox no longer asks for `scripting` or `declarativeNetRequest`.** Both
  are Manifest V3 APIs that only the Chrome build calls; Firefox injects with
  `tabs.executeScript` and rewrites headers with blocking `webRequest`. Dropping
  them removes the "Block content on any page" install warning on Firefox.
  Updating asks for nothing new.

## [1.6.1] — 2026-11-12

### Fixed

- **Page-context requests wait out the bot checks in front of Nitter
  instances.** Gandalf, Shield and r4fo's proof-of-work were not recognised, so
  the parked tab fetched before the check cleared and handed back the check
  page. They are now waited for like Cloudflare and Anubis, and a lapsed one is
  re-earned by reloading the tab. Aragorn (a click) is recognised too, and ends
  in the existing "complete it in the pinned tab" error.

## [1.6.0] — 2026-11-09

### Added

- **Progress and cancelling for `networkRequest`.** `options.onProgress` is
  called with `{ loaded, total }` as the response body arrives (`total` only
  when the server states an uncompressed length), and `init.signal` cancels the
  request, aborting the download in the extension too.

### Fixed

- **Responses of any size.** A response used to travel in one message, which
  chrome caps at 64 MiB; with base64 that meant a file over about 48 MB could
  not be fetched at all. The body now streams from the background in chunks,
  each acknowledged before the next is read.
- **Long downloads no longer time out.** The 60 second timeout now restarts on
  every chunk, so it only fires when nothing arrives, instead of failing any
  request that took longer than a minute in total.
- **The source archive is source only.** Local test coverage reports were
  being zipped into the archive AMO reviews; they're excluded now.

## [1.5.1] — 2026-10-27

### Fixed

- **Page-context requests get past Anubis.** lobste.rs guards only `/search`
  with an Anubis proof-of-work check, so the page parked on the origin never
  ran it, and the origin's landing page serves `connect-src 'none'`, which
  refused the in-page fetch outright. When a GET comes back as the Anubis page
  or fails, the extension now opens its own pinned tab on the origin, follows
  it to the requested url from inside the page (lobste.rs sends an empty 403
  for a /search load with no Referer, which a new tab would be), lets the check
  clear there and retries from that page. A tab stuck on the browser's error
  page now counts as a failed request, so it is replaced instead of failing
  every search.
- **A borrowed tab is left alone.** Page-context reuses a tab the user already
  has open on the site; it used to close that tab when it went idle or when
  clearance expired. It now closes only tabs it opened.
- **Firefox: page-context on sites whose CSP forbids inline scripts.** The
  injected script is now noticed as blocked straight away instead of after the
  20 second timeout, and the request falls back to the content script's
  `content.fetch`, which still goes out as the page.

## [1.5.0] — 2026-10-06

### Added

- **Proof-of-origin tokens.** YouTube now streams only about a minute of most
  videos to a client that cannot show a token from its BotGuard check, and that
  check yields a usable token only on youtube.com, so a plugin cannot mint one.
  `window.InfoGata.mintPoToken(origin, contentBinding, overrides?)` mints it in
  a hidden youtube.com frame inside the calling app's tab. The API names no
  site; what YouTube needs is a provider table in the extension, and the page
  supplies only data. The frame uses the BotGuard VM youtube.com's own page
  loads, so the extension never fetches or evaluates remote code. Unlike
  page-context, which parks a pinned tab because its sites refuse to be framed,
  the provider's framing headers are lifted for the one marked minter url, only
  when an authorized app embeds it, so a music app does not keep a tab open.
  Works in Chrome and Firefox.
- **The minter frame is anonymous.** Its load and every request its page makes
  go out without cookies, and its responses cannot set any, so the user's
  YouTube account is never involved. That is also why it asks no consent.
  Header changes and cookie stripping exist only while a tab has a frame, which
  is removed after ten idle minutes, when the tab closes, or when it leaves the
  app.

### Changed

- The Firefox path that runs a function as the page (`<script>` element plus
  `postMessage`) moved from `page-context.ts` to `src/page-script.ts`, so the
  minter shares it. It now also reports an error the function throws before
  returning a promise.

## [1.4.0] — 2026-09-04

### Added

- **Page-context requests.** Some sites answer on where a request came from
  rather than on what headers it carries, and refuse anything else. A plugin can
  now name such URLs in its manifest as `pageContextRequests`, and the extension
  runs those fetches from a tab parked on that site instead of from the
  background worker. The tab is pinned, opened in the background, titled
  "Loading for InfoGata" so it does not read as a stray, and closed once it goes
  unused; a tab the user already has open on the site is reused first. This is
  the only way to reach such a site: the header the check reads is
  browser-controlled and cannot be forged, and a hidden iframe is refused
  because an embedded frame is cross-site by construction.
- **A separate consent prompt for it.** Keeping a tab open on a site and reading
  pages through it is a larger capability than sending cookies, so it asks on
  its own rather than riding on the credential prompt, and says plainly that a
  tab will stay open. As with `siteMatchPatterns`, a pattern only nominates a
  host: a wildcard host is rejected, and the URL must genuinely be on the site
  the pattern names.

## [1.3.0] — 2026-08-31

### Security

- **Requests no longer carry the user's login unless the user has allowed that
  host.** A plugin's `siteMatchPatterns` previously granted `credentials:
  "include"` on any URL they matched, and the patterns came straight from the
  page — a plugin passing `https://*/*` could read every site the user was
  signed in to. Patterns now only *nominate* a host: a wildcard host is rejected
  outright, the URL must genuinely be on the site the pattern names, and a
  consent window asks the user before any cookies are sent. Denied requests are
  still performed, just anonymously.
- **The login flow asks first.** `openLoginWindow` used to open any URL a plugin
  named and hand back whatever headers and cookies it captured, with no
  confirmation. It now names every domain involved and the exact credentials it
  will capture, and refuses non-http(s) URLs.
- **Redirect rules are bound to the origin that registered them**, so an
  authorized site can no longer register rules wearing another app's identity,
  and are capped per origin.
- **Fixed an open redirect.** `buildRedirectUrl` concatenated the app origin and
  the redirect path, so a path of `@evil.com` parsed as userinfo and sent the
  tab to a host the popup never displayed. It now resolves against the origin
  and refuses anything that lands elsewhere.
- **Fixed a listener leak in the login flow.** `onBeforeSendHeaders` listeners
  were registered per sign-in and never removed.
- **Removed `web_accessible_resources`.** `content-script.js` was exposed to
  every URL, letting any page detect the extension. Nothing needed it.

### Added

- A popup section to review and revoke which sites plugins may use your login
  for.
- A development-only "Skip consent prompts" toggle, so iterating on a plugin is
  not interrupted by a prompt per host. It is compiled out of release builds,
  and `npm run check:bundle` fails CI if any dev-only code reaches one.
- `PRIVACY.md`, `SECURITY.md`, and `STORE.md` (permission justifications and
  store disclosures).
- CI running typecheck, tests, and both browser builds on every pull request,
  and attaching the store zips to every build of `master`.

### Changed

- The production build dropped from 856 kB to 57 kB. The debug page — a
  development tool that drives the privileged fetch with arbitrary input — is no
  longer included in release builds, and 581 kB of font was removed.
- The version is now maintained only in `package.json`.
- The two `console.log` calls that fired on every authorized page load are
  development-only.

### Fixed

- The bundled Inter font never actually loaded. Its `@font-face` rules declared
  `font-family: "Inter", sans-serif`, which is not a valid family descriptor, so
  the faces registered under no name. The popup has always rendered in the
  generic `sans-serif`; the unreachable font files were removed. Appearance is
  unchanged.
- A plugin's network request is always answered, even when it fails. A failed
  request used to leave the calling app awaiting a promise that never settled,
  which surfaced as a page that loaded forever instead of reporting an error.
- A request that never receives a response now times out after 60 seconds rather
  than hanging indefinitely.
- Plugin network requests failed in Firefox with `Permission denied to access
  property "then"`. The hook runs in the content script's sandbox there, across
  an Xray boundary from the page, and `networkRequest` had become an `async`
  function — which returns a promise from the sandbox's realm, burying the
  page-realm promise inside one the page is not allowed to read. It builds the
  page's promise directly again.

## [1.2.0] — 2026-08-10

### Added

- An optional light mode for the popup, following `prefers-color-scheme` unless
  pinned.

### Changed

- Redirect offers moved from an in-page banner to a badge on the toolbar icon,
  so the extension no longer injects anything into the pages you browse.

## [1.1.0] — 2026-07-26

### Added

- Site redirects: plugins can register rules so the extension offers to open a
  matching page in the corresponding InfoGata app, with a default app per plugin
  and per-rule enable, disable, and delete.
- SocialGata support.
- A development-only debug page for exercising network requests.
- Vitest, replacing Jest, with coverage.

### Changed

- Migrated the build from Parcel to WXT, which generates both the Chrome MV3 and
  Firefox MV2 manifests.
- The options page became a popup.
- Requests matching a plugin's declared `siteMatch` patterns were sent with
  credentials. (Superseded in Unreleased, which puts that behind user consent.)

### Fixed

- The toolbar icon was missing because the extension declared no icons.
- Request bodies are serialized so they survive cross-context message passing.
- The hook script is injected immediately when an origin is added, rather than
  on the next page load.
- A warning is logged when a plugin's redirect pattern fails to compile, instead
  of failing silently.

## [1.0.0] — 2023-01-27

First release.

### Added

- CORS-free network requests for plugins running in the InfoGata web apps, via
  the `window.InfoGata` hook.
- Plugin authentication: a login window whose cookies and headers are captured
  and returned to the requesting plugin.
- `getVersion()` for feature detection from the page.
- A popup for managing the list of authorized origins.
- The extension's own `Origin` header is stripped from its requests to
  youtube.com, which otherwise rejects them.

[Unreleased]: https://github.com/InfoGata/infogata-extension/compare/1.9.0...HEAD
[1.9.0]: https://github.com/InfoGata/infogata-extension/compare/1.8.1...1.9.0
[1.8.1]: https://github.com/InfoGata/infogata-extension/compare/1.8.0...1.8.1
[1.8.0]: https://github.com/InfoGata/infogata-extension/compare/1.7.1...1.8.0
[1.7.1]: https://github.com/InfoGata/infogata-extension/compare/1.7.0...1.7.1
[1.7.0]: https://github.com/InfoGata/infogata-extension/compare/1.6.2...1.7.0
[1.6.2]: https://github.com/InfoGata/infogata-extension/compare/1.6.1...1.6.2
[1.6.1]: https://github.com/InfoGata/infogata-extension/compare/1.6.0...1.6.1
[1.6.0]: https://github.com/InfoGata/infogata-extension/compare/1.5.1...1.6.0
[1.5.1]: https://github.com/InfoGata/infogata-extension/compare/1.5.0...1.5.1
[1.5.0]: https://github.com/InfoGata/infogata-extension/compare/1.4.0...1.5.0
[1.4.0]: https://github.com/InfoGata/infogata-extension/compare/1.3.0...1.4.0
[1.3.0]: https://github.com/InfoGata/infogata-extension/compare/1.2.0...1.3.0
[1.2.0]: https://github.com/InfoGata/infogata-extension/compare/1.1.0...1.2.0
[1.1.0]: https://github.com/InfoGata/infogata-extension/compare/1.0.0...1.1.0
[1.0.0]: https://github.com/InfoGata/infogata-extension/releases/tag/1.0.0
