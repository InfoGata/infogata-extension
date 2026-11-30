/**
 * Marks the document when the extension runs on Android.
 *
 * Firefox for Android shows the popup as a full page rather than a panel
 * anchored to the toolbar, so the panel's fixed desktop size does not apply
 * there; `popup.css` undoes it under `html[data-platform="android"]`. A media
 * query cannot make this call: a desktop popup's viewport is sized by its own
 * content, so a width query would feed back into the size it is measuring.
 */
export const markPlatform = async (): Promise<void> => {
  try {
    const { os } = await browser.runtime.getPlatformInfo();
    if (os === "android") document.documentElement.dataset.platform = "android";
  } catch {
    // No platform info: keep the desktop layout.
  }
};
