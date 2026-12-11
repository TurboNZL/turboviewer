import { start, enhanceSelects } from 'turbothemes';

/**
 * The stats page wears the engine's themes (turbothemes, from TurboNZL/turboengine). Everything is built into the extension:
 * no online theme updates (an extension must not download code or styles, and it must not go online on its own), no CDN fonts
 * (they would tell a third party that this page was opened), no Liquid Glass refraction (heavy for a page you read).
 * The choice is remembered in the page's localStorage under `turboviewer.appearance`; the default follows the system's light or dark setting.
 */
export const themes = start({
  persist: true,
  picker: true,
  appearance: { theme: 'system', ui: 'liquid' }, // explicit: the stock picker has no "match this device" entry, so 'auto' would leave its drop-downs blank
  storagePrefix: 'turboviewer',
  fonts: 'none',
  source: false,
  autoUpdate: false,
  lens: () => false,
});

/** Drop-downs are drawn by the look, never by the OS: call after rendering filters. */
export const themeSelects = () => enhanceSelects();

/** The stock picker has a "Check for newer themes" button. Looks are built into this extension and it never goes online for them, so that section is removed as the picker draws it. */
if (typeof MutationObserver !== 'undefined') {
  new MutationObserver(() => {
    for (const b of document.querySelectorAll('turbo-themes-picker button.btn')) if (b.textContent === 'Check for newer themes') b.closest('.tt-sec')?.remove();
  }).observe(document.documentElement, { childList: true, subtree: true });
}
