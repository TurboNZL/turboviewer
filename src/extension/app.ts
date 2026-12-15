/**
 * app.js: TurboViewer's page inside youtube.com (desktop, 2026-12-15). host.ts imports it once TurboViewer's own <body> exists. The order matters:
 * app-prep fills the body and makes the screens, then the stats page, the player screen and the Shorts screen start in it (each module runs when imported,
 * in this order). All of it runs in the extension's isolated world, the same as content.js, so desktop-own.ts can call the screens directly.
 */
import './app-prep.ts';
import './stats.ts';
import './watch-ui.ts';
import './shorts-ui.ts';
