import { describe, expect, it } from 'vitest';
import { scopeCss, scopeDocCss } from '../src/extension/css-scope.ts';

describe('css-scope: a page sheet moved into a shadow root or our own body', () => {
  it('turns html, :root and body into the root and body boxes', () => {
    expect(scopeCss('html{color:red}body{margin:0}:root{--a:1}')).toBe(':where(.tv-root){color:red}.tv-body{margin:0}:where(.tv-root){--a:1}');
    expect(scopeCss('html[data-ui="liquid"] .btn{x:1}')).toBe(':where(.tv-root)[data-ui="liquid"] .btn{x:1}');
    expect(scopeCss('html.tw-desk body .a,body>.b{x:1}')).toBe(':where(.tv-root).tw-desk .tv-body .a,.tv-body>.b{x:1}');
  });
  it('leaves names that only contain the words alone', () => {
    expect(scopeCss('.body{x:1}#html{x:1}.tbody{x:1}tbody{x:1}')).toBe('.body{x:1}#html{x:1}.tbody{x:1}tbody{x:1}');
  });
  it('scopes the document copy to our body on youtube.com', () => {
    expect(scopeDocCss('body{margin:0}html{font-size:16px}')).toBe('body#tv-body{margin:0}:where(html.tv-host){font-size:16px}');
  });
});
