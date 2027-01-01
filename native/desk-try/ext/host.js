// Home only: on any other page YouTube is left as it is.
(() => {
  if (window.top !== window || location.pathname !== '/') return;
  const html = document.documentElement;
  html.setAttribute('data-tv-try', '');
  const style = document.createElement('style');
  style.textContent = 'html,body{overflow:hidden!important;background:#0b0b0e!important}body>*{visibility:hidden!important}body>canvas{visibility:visible!important;position:fixed!important;inset:0!important;z-index:2147483647!important;width:100vw!important;height:100vh!important}';
  html.appendChild(style);
  let home = '', app = null;
  document.addEventListener('tv-home', (e) => { home = String(e.detail || ''); app?.give_home(home); });
  async function picture(url) {
    if (!/^https:\/\/(i\.ytimg\.com|yt3\.ggpht\.com|yt3\.googleusercontent\.com)\//.test(url)) return;
    try {
      const b = await createImageBitmap(await (await fetch(url, { credentials: 'omit' })).blob());
      const w = Math.min(b.width, 480), h = Math.round(b.height * w / b.width);
      const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
      c.drawImage(b, 0, 0, w, h);
      app.give_picture(url, w, h, new Uint8Array(c.getImageData(0, 0, w, h).data.buffer));
    } catch { /* the card stays without its picture */ }
  }
  async function start() {
    const m = await import(chrome.runtime.getURL('tv-desk-try.js'));
    try { await m.default(); } catch (e) { if (!String(e).includes('Using exceptions for control flow')) throw e; }
    app = m;
    if (home) app.give_home(home);
    setInterval(() => {
      for (const url of app.wanted().split('\n')) if (url) void picture(url);
      if (app.wants_more()) document.dispatchEvent(new CustomEvent('tv-home-more'));
      const to = app.going();
      if (/^\/(watch\?v=|shorts\/)[\w-]{6,20}/.test(to)) location.assign(to);
    }, 100);
  }
  const ready = () => void start().catch((e) => { style.remove(); console.error('TurboViewer test could not start', e); });
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', ready, { once: true }) : ready();
})();
