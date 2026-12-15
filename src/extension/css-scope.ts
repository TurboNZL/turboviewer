/**
 * (2026-12-15, the desktop rebuild) The player and Shorts screens now live in shadow roots inside youtube.com's own document (app.ts), not in pages of
 * their own. Their style sheets (the engine's base.css, the themes, watch-ui-page.css, shorts-ui-page.css) were written for a whole page, so the
 * `html`, `:root` and `body` in their selectors are turned into the two elements that stand for them in the shadow root: `.tv-root` and `.tv-body`.
 * Pure, for tests and the build.
 */
export function scopeCss(css: string, root = '.tv-root', body = '.tv-body'): string {
  return css.replace(/(^|[\s,{}>(+~])(html|body|:root)(?=[\s.,:{[>)#~+]|$)/g, (_m, pre: string, el: string) => pre + (el === 'body' ? body : root));
}
/**
 * The same for youtube.com's own document (host.ts): TurboViewer's page is the second <body> (#tv-body), and its rules for `html` apply only while
 * TurboViewer is up (`html.tv-host`), so YouTube's own pages (a channel, results) look as YouTube made them when they show.
 */
export const scopeDocCss = (css: string): string => scopeCss(css, 'html.tv-host', 'body#tv-body');
