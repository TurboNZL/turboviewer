import { themeSelects, watchThemeTokens } from './appearance.ts';
import { CAPTION_BG_COLOURS, CAPTION_FONTS, CAPTION_SIZES, CAPTION_TEXT_COLOURS, DEFAULT_CAPTIONS, captionFamily, captionShadow, normalizeLook, rgba, type Look, type ThemeTokens } from '../core/look.ts';
import { DAY, channelUrl, completion, formatDuration, thumbUrl, watchUrl, type Watch } from '../core/model.ts';
import { RANGES, computeStats, timeSeries, type Stats, type TopRow } from '../core/stats.ts';
import { computeInsights } from '../core/insights.ts';
import { DEFAULT_FILTER, activeCount, filterRange, filterWatches, type Filter } from '../core/filter.ts';
import { dropTakeoutTwins, parseTakeout } from '../core/takeout.ts';
import { makeBackup, mergeImports, mergeWatches, parseBackup, seal, unseal, type Sealed } from '../core/backup.ts';
import { buildReport, sendReport, type AppFacts } from '../core/diagnostics.ts';
import { SYNC_PATH, makeCode, normalizeAddress, normalizeCode } from '../core/sync.ts';
import { NO_ACCOUNT, cleanAccount, listAccounts, reassign } from '../core/accounts.ts';
import { groupImports, importIdFor, removeImport, upsertImport, visibleWatches, type ImportInfo } from '../core/imports.ts';
import { allWatches, clearWatches, getMeta, putWatches, removeWatches, setMeta } from './db.ts';
import { autoCheckOn, canUseHelper, helperInfo, installViaHelper, type HelperInfo, canUpdateInPlace, checkNow, currentVersion, installUpdate, isUpdate, lastState, nativeApp, pickFolder, storedFolderName, type UpdateState } from './updater.ts';
import { calendar, clockChart, esc, hourChart, series, split, weekdayChart } from './charts.ts';

type Tab = 'overview' | 'top' | 'activity' | 'insights' | 'history' | 'data' | 'app';
const TABS: [Tab, string][] = [['overview', 'Overview'], ['top', 'Top'], ['activity', 'Activity'], ['insights', 'Insights'], ['history', 'History'], ['data', 'Data'], ['app', 'This App']];

interface DiagSettings { on: boolean; repo: string; token: string }
const DEFAULT_DIAG: DiagSettings = { on: false, repo: 'TurboNZL/turbofeedback', token: '' };
const state = {
  tab: 'overview' as Tab, filter: { ...DEFAULT_FILTER } as Filter, all: [] as Watch[], imports: [] as ImportInfo[], update: null as UpdateState | null, autoUpdate: true, helper: undefined as HelperInfo | null | undefined, copied: false, updateProblem: '', folder: '', updateMsg: '', updateBusy: false, thumbs: false, diag: DEFAULT_DIAG as DiagSettings, diagShow: false, diagMsg: '', look: normalizeLook(null) as Look, sync: { address: '', code: '', busy: false, msg: '', addrIn: '', codeIn: '' }, device: 'This browser', account: '', importAccount: '',
  top: { kind: 'channels' as 'channels' | 'videos', by: 'plays' as 'plays' | 'ms' }, metric: 'auto' as 'auto' | 'plays' | 'ms', historyLimit: 100, notice: null as { kind: 'ok' | 'bad'; text: string } | null,
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const initial = (s: string) => esc((s.trim()[0] ?? '?').toUpperCase());
const dur = (ms: number) => (ms > 0 ? formatDuration(ms) : '—');

async function load(): Promise<void> {
  state.all = dropTakeoutTwins(await allWatches());
  state.imports = await getMeta<ImportInfo[]>('imports', []);
  void helperInfo().then((h) => { state.helper = h; if (state.tab === 'app') render(); });
  state.updateProblem = await getMeta('updateProblem', '');
  state.update = await lastState(); state.autoUpdate = await autoCheckOn(); state.folder = await storedFolderName();
  state.thumbs = await getMeta('thumbs', false);
  state.device = await getMeta('device', 'This browser');
  state.account = await getMeta('account', '');
  state.diag = { ...DEFAULT_DIAG, ...(await getMeta<Partial<DiagSettings>>('diag', {})) };
  state.look = normalizeLook(await getMeta<unknown>('look', null));
  state.importAccount = await getMeta('importAccount', '');
  state.filter = { ...DEFAULT_FILTER, ...(await getMeta<Partial<Filter>>('filter', {})) };
}

const saveFilter = () => setMeta('filter', state.filter);
const saveImports = () => setMeta('imports', state.imports);
/** What the stats are computed from: everything except the files the user has hidden. */
const visible = () => visibleWatches(state.all, state.imports);

// ---------- pieces ----------
function tiles(s: Stats): string {
  const t = (v: string, l: string) => `<div class="tile card"><b>${v}</b><span>${l}</span></div>`;
  return `<div class="tiles">${t(String(s.plays), 'watches')}${t(s.ms ? formatDuration(s.ms) : '—', 'time watched' + (s.estimatedPlays ? ' (measured)' : ''))}${t(String(s.distinctVideos), 'different videos')}${t(String(s.distinctChannels), 'channels')}${t(`${s.currentStreak} day${s.currentStreak === 1 ? '' : 's'}`, `current streak · best ${s.longestStreak.days}`)}${t(s.avgMsPerDay ? formatDuration(s.avgMsPerDay) : '—', 'per day on average')}</div>`;
}

function topRows(rows: TopRow[], kind: 'channels' | 'videos', by: 'plays' | 'ms', n = 10): string {
  if (!rows.length) return '<p class="muted">Nothing yet.</p>';
  const list = [...rows].sort((a, b) => b[by] - a[by] || b.plays - a.plays).slice(0, n);
  return `<ul class="list">${list.map((r, i) => {
    const href = kind === 'videos' ? `https://www.youtube.com/watch?v=${r.videoId}` : channelUrl(r.channelId) ?? `https://www.youtube.com/results?search_query=${encodeURIComponent(r.label)}`;
    const pic = kind === 'videos' && state.thumbs && r.videoId ? `<img class="thumb" loading="lazy" referrerpolicy="no-referrer" src="${thumbUrl(r.videoId)}" alt="">` : `<span class="avatar">${initial(r.label)}</span>`;
    return `<li class="row"><span class="rank">${i + 1}</span>${pic}<div class="grow"><div class="t"><a href="${esc(href)}" target="_blank" rel="noreferrer noopener">${esc(r.label)}</a></div>${kind === 'videos' ? `<div class="s">${esc(r.sub)}</div>` : ''}</div><div class="num"><b>${r.plays}</b> watches${r.ms > 0 ? `<br>${dur(r.ms)}` : ''}</div></li>`;
  }).join('')}</ul>`;
}

function empty(): string {
  return `<div class="empty"><h2>No history yet</h2><p class="muted">Watch something on YouTube with this extension on, and it appears here. To bring in your past,<br>import your Google Takeout watch history.</p><p><button class="btn btn-accent" data-go="data">Import history</button></p></div>`;
}

/** A small notice on every tab when a newer release is out; the Data tab has the controls. */
function updateBanner(): string {
  return isUpdate(state.update) && state.tab !== 'data' ? `<div class="notice" role="status">TurboViewer ${esc(state.update.latest.version)} is available (you have ${esc(currentVersion())}). <button class="btn" data-go="data">Update</button></div>` : '';
}

const isFirefox = () => /Firefox\//.test(navigator.userAgent);

/** The one-time setup of the updater helper (Linux): the command downloads this release, unzips it and runs its install script. */
function installCommand(rel: { version: string; zipUrl: string | null }): string {
  const zip = rel.zipUrl ?? `https://github.com/TurboNZL/turboviewer/releases/download/v${rel.version}/turboviewer-${rel.version}-extension.zip`;
  return `cd "$(mktemp -d)" && curl -fsSLO ${zip} && unzip -q turboviewer-*-extension.zip && bash native/install.sh`;
}
function helperSteps(rel: { version: string; zipUrl: string | null }): string {
  const cmd = installCommand(rel);
  return `<p>To update from here, install the TurboViewer helper once on this computer (Linux). Paste this in a terminal:</p><pre class="cmd"><code id="updCmd">${esc(cmd)}</code></pre><div class="form"><button class="btn" id="updCopy">${state.copied ? 'Copied' : 'Copy command'}</button><button class="btn" id="updRetry">I've installed it</button></div><p class="muted">It puts TurboViewer in ~/.local/share/turboviewer/extension and registers the helper with Brave (and Chrome, Chromium or Edge when you use them). Then, in brave://extensions, load that folder with "Load unpacked" (Ctrl+H shows hidden folders) and remove the old copy. Export a backup first: the new copy has its own storage, so restore the backup there.</p>`;
}

function updatesCard(): string {
  const u = state.update, newer = isUpdate(u), inPlace = canUpdateInPlace();
  const head = newer ? `<p><b>Version ${esc(u.latest.version)}</b> is available. You have ${esc(currentVersion())}.</p>${u.latest.notes ? `<p class="muted">${esc(u.latest.notes.slice(0, 400))}</p>` : ''}` : `<p>You have the latest version (${esc(currentVersion())}).${u?.checkedAt ? ` <span class="muted">Checked ${new Date(u.checkedAt).toLocaleString()}.</span>` : ''}</p>${u?.error ? `<p class="muted">The last check failed: ${esc(u.error)}</p>` : ''}`;
  const app = nativeApp();
  const how = !newer ? '' : app
    ? (u.latest.apkUrl ? `<div class="form"><button class="btn btn-accent" id="updApk"${state.updateBusy ? ' disabled' : ''}>Download and install ${esc(u.latest.version)}</button></div><p class="muted">The app downloads the update from GitHub; Android then asks you to confirm the install. The first time it may ask to allow installs from TurboViewer.</p>` : `<p class="muted">This release has no Android app file yet.</p>`)
    : state.helper
    ? `<div class="form"><button class="btn btn-accent" id="updNow"${state.updateBusy ? ' disabled' : ''}>Update now to ${esc(u.latest.version)}</button></div><p class="muted">The TurboViewer helper downloads the release from GitHub, checks it, puts it in ${esc(state.helper.folder)} and the extension reloads. No save boxes.</p>`
    : canUseHelper() && !isFirefox()
    ? `${helperSteps(u.latest)}${inPlace ? `<p class="muted">Or, in this browser, pick the extension's folder once and install from here:</p><div class="form"><button class="btn" id="updPick">${state.folder ? `Folder: ${esc(state.folder)} (change)` : 'Choose the extension folder'}</button><button class="btn" id="updInstall"${state.folder && !state.updateBusy ? '' : ' disabled'}>Install ${esc(u.latest.version)}</button></div>` : ''}`
    : isFirefox() ? `<p class="muted">Firefox updates this extension by itself when it was installed from the signed .xpi from the releases page (it checks about once a day). To update right now: Firefox menu → Add-ons → TurboViewer → ⋯ → Check for updates.</p><div class="form"><a class="btn" style="text-decoration:none" href="${esc(u.latest.page)}" target="_blank" rel="noreferrer noopener">Open the release page</a></div>`
    : `<div class="form"><a class="btn btn-accent" style="text-decoration:none" href="${esc(u.latest.zipUrl ?? u.latest.page)}" target="_blank" rel="noreferrer noopener">Download ${esc(u.latest.version)}</a></div><p class="muted">This browser cannot write to the extension folder. A signed Firefox install updates itself; otherwise download the zip and replace the files.</p>`;
  return `<h2>Updates</h2><div class="card">${head}${how}${state.updateMsg ? `<div class="notice" role="status">${esc(state.updateMsg)}</div>` : ''}
    ${state.updateProblem ? `<div class="notice bad" role="status">${esc(state.updateProblem)}</div>` : ''}
    ${sw('autoUpdate', state.autoUpdate, 'Check for updates every 12 hours')}<div class="form"><button class="btn" id="updCheck"${state.updateBusy ? ' disabled' : ''}>Check now</button></div>
    <p class="muted">A check is one anonymous request to this project's GitHub releases page, with nothing about you in it. Turn it off and nothing is ever sent.</p></div>`;
}

/** "Watching now": the newest measured watch was updated in the last 15 seconds. */
function nowWatching(now: number): string {
  const w = [...state.all].reverse().find((x) => x.exact);
  if (!w || now - w.ts > 15_000) return '';
  return `<div class="notice ok live" role="status"><b>● Watching now</b> · ${esc(w.title)} <span class="muted">· ${esc(w.channel)} · ${formatDuration(w.ms)} so far</span></div>`;
}

// ---------- tabs ----------
/** Charts show time when every watch is measured, and watches when some came from Takeout (it has no durations, so those years would look empty). */
const metricFor = (s: Stats): 'ms' | 'plays' => (state.metric !== 'auto' ? (state.metric === 'ms' && s.ms === 0 ? 'plays' : state.metric) : s.ms > 0 && s.estimatedPlays === 0 ? 'ms' : 'plays');
const metricToggle = (cur: 'ms' | 'plays', s: Stats) => (s.ms > 0 && s.estimatedPlays > 0 ? `<div class="form"><span class="muted">Show</span><button class="btn${cur === 'plays' ? ' btn-accent' : ''}" data-metric="plays">Watches</button><button class="btn${cur === 'ms' ? ' btn-accent' : ''}" data-metric="ms">Time (measured only)</button></div>` : '');

function overview(s: Stats, now: number): string {
  const range = filterRange(state.filter, now);
  const by = metricFor(s), ts = timeSeries(s, range, now, by);
  const k = s.kinds, total = k.video.plays + k.short.plays + k.live.plays;
  return `${nowWatching(now)}${tiles(s)}
  <h2>${by === 'ms' ? 'Time watched' : 'Watches'} over time</h2>${metricToggle(by, s)}<div class="card">${series(ts.points, by)}</div>
  <div class="two">
    <div><h2>Top channels</h2><div class="card">${topRows(s.topChannels, 'channels', 'plays', 5)}</div></div>
    <div><h2>Top videos</h2><div class="card">${topRows(s.topVideos, 'videos', 'plays', 5)}</div></div>
  </div>
  ${total ? `<h2>What you open</h2><div class="card">${split([{ label: 'Videos', value: k.video.plays, color: 'hsl(var(--accent))' }, { label: 'Shorts', value: k.short.plays, color: 'hsl(var(--warn))' }, { label: 'Live', value: k.live.plays, color: 'hsl(var(--good))' }])}</div>` : ''}
  ${s.onThisDay.length ? `<h2>On this day</h2><div class="card">${s.onThisDay.slice(0, 5).map((d) => `<div class="row"><span class="rank year">${d.year}</span><div class="grow"><div class="t">${d.plays} watches</div><div class="s">${esc(d.top ?? '')}</div></div></div>`).join('')}</div>` : ''}`;
}

function top(s: Stats): string {
  const { kind, by } = state.top, rows = kind === 'channels' ? s.topChannels : s.topVideos;
  const sel = (v: string, l: string, cur: string, attr: string) => `<button class="btn${v === cur ? ' btn-accent' : ''}" data-${attr}="${v}">${l}</button>`;
  return `<div class="form">${sel('channels', 'Channels', kind, 'kind')}${sel('videos', 'Videos', kind, 'kind')}<span class="muted">sorted by</span>${sel('plays', 'Watches', by, 'by')}${sel('ms', 'Time', by, 'by')}</div>
  ${by === 'ms' && s.ms === 0 ? '<div class="notice">Time needs measured watches (from the extension). Imported Takeout history only has when a video was opened, so this sorts by watches until the extension has recorded some.</div>' : ''}
  <div class="card">${topRows(rows, kind, by, 50)}</div>`;
}

function activity(s: Stats, now: number): string {
  const by = metricFor(s);
  const range = filterRange(state.filter, now), ts = timeSeries(s, range, now, by);
  const hours = by === 'ms' ? s.byHour : s.clock.reduce((a, r) => a.map((v, h) => v + r[h]), Array<number>(24).fill(0));
  return `<h2>Last year</h2><div class="card">${calendar(s.playsByDay, now)}</div>
  <h2>${by === 'ms' ? 'Time watched' : 'Watches'} over time</h2>${metricToggle(by, s)}<div class="card">${series(ts.points, by)}</div>
  <div class="two"><div><h2>By hour of day</h2><div class="card">${hourChart(hours, (v) => (by === 'ms' ? formatDuration(v) : `${v} watches`))}</div></div>
  <div><h2>By weekday</h2><div class="card">${weekdayChart(s.byWeekday)}</div></div></div>
  <h2>Weekday × hour</h2><div class="card">${clockChart(s.clock)}</div>
  <div class="two"><div><h2>Streaks</h2><div class="card">${s.streaks.length ? s.streaks.map((r) => `<div class="row"><span class="rank">${r.days}d</span><div class="grow"><div class="t">${r.from} → ${r.to}</div></div>${r.running ? '<span class="badge">running</span>' : ''}</div>`).join('') : '<p class="muted">No streaks yet.</p>'}</div></div>
  <div><h2>Sessions</h2><div class="card">${s.sessions.count ? `<div class="row"><div class="grow">Sessions</div><div class="num"><b>${s.sessions.count}</b></div></div><div class="row"><div class="grow">Longest</div><div class="num"><b>${formatDuration(s.sessions.longestMs)}</b></div></div><div class="row"><div class="grow">Average</div><div class="num"><b>${formatDuration(s.sessions.avgMs)}</b></div></div><p class="muted">A new session starts after 30 minutes with nothing playing.</p>` : '<p class="muted">Sessions need measured watches from the extension.</p>'}</div></div></div>
  ${s.devices.length > 1 || (s.devices[0] && s.devices[0].name !== 'Unknown') ? `<h2>Where you watch</h2><div class="card">${split(s.devices.map((d, i) => ({ label: d.name, value: d.plays, color: ['hsl(var(--accent))', 'hsl(var(--warn))', 'hsl(var(--good))', '#6aa9ff', '#b48cff'][i % 5] })))}</div>` : ''}`;
}

function insightsTab(now: number): string {
  const f = state.filter, list = computeInsights(applyForInsights(), filterRange(f, now), { minMs: 0, now }); // insights judge short watches themselves ("quick exits"), so the length filter does not apply
  if (!list.length) return '<div class="notice">Insights appear once there is enough history to say something honest. Keep watching, or import your Takeout history.</div>';
  return `<div class="insights">${list.map((i) => `<div class="card insight"><h3>${esc(i.title)}${i.needs === 'exact' ? '<span class="badge" title="Needs measured watches from the extension">measured</span>' : ''}</h3><div class="v">${esc(i.value)}</div><p>${esc(i.text)}</p></div>`).join('')}</div>`;
}
const applyForInsights = () => filterWatches(visible(), { ...state.filter, range: 'all', minMs: 0 });

function history(now: number): string {
  const rows = filterWatches(visible(), state.filter, now).sort((a, b) => b.ts - a.ts);
  const shown = rows.slice(0, state.historyLimit);
  if (!rows.length) return '<p class="muted">No watches match.</p>';
  return `${nowWatching(now)}<p class="muted">${rows.length} watches</p><div class="card"><ul class="list">${shown.map((w) => {
    const c = completion(w);
    const pic = state.thumbs ? `<img class="thumb" loading="lazy" referrerpolicy="no-referrer" src="${thumbUrl(w.videoId)}" alt="">` : `<span class="avatar">${initial(w.channel)}</span>`;
    return `<li class="row">${pic}<div class="grow"><div class="t"><a href="${esc(watchUrl(w))}" target="_blank" rel="noreferrer noopener">${esc(w.title)}</a>${w.kind !== 'video' ? `<span class="badge">${w.kind}</span>` : ''}${w.exact ? '' : '<span class="badge" title="From a Takeout import: no watch time">imported</span>'}</div><div class="s">${esc(w.channel)} · ${new Date(w.ts).toLocaleString()}</div></div><div class="num">${w.exact ? `<b>${formatDuration(w.ms)}</b>${c !== null ? `<div class="bar"><i style="width:${Math.round(c * 100)}%"></i></div>` : ''}` : ''}</div><button class="btn" data-del="${esc(w.id)}" title="Delete this watch" aria-label="Delete this watch">✕</button></li>`;
  }).join('')}</ul></div>${rows.length > shown.length ? `<p><button class="btn" id="more">Show ${Math.min(200, rows.length - shown.length)} more</button></p>` : ''}`;
}

/** The imported files as groups: what each holds right now, hide it from the stats, or take it out. */
function importedFiles(): string {
  const groups = groupImports(state.all, state.imports);
  const ext = state.all.filter((w) => !w.importId && w.exact).length;
  const range = (a: number | null, b: number | null) => (a === null || b === null ? '' : `${new Date(a).toLocaleDateString()} – ${new Date(b).toLocaleDateString()}`);
  const rows = groups.map((g) => `<div class="row"><div class="grow"><div class="t">${esc(g.name)}${g.hidden ? '<span class="badge">hidden from stats</span>' : ''}</div><div class="s">${g.count} watches${range(g.from, g.to) ? ` · ${range(g.from, g.to)}` : ''}${g.at ? ` · imported ${new Date(g.at).toLocaleDateString()}` : ''}</div></div><input class="input" type="text" maxlength="40" data-impacct="${esc(g.id)}" value="${esc(g.account)}" placeholder="Account" aria-label="Account for ${esc(g.name)}"><button class="btn" data-imp-hide="${esc(g.id)}">${g.hidden ? 'Show' : 'Hide'}</button><button class="btn danger" data-imp-del="${esc(g.id)}">Remove</button></div>`).join('');
  return `<h2>Imported files</h2><div class="card">
    <div class="row"><div class="grow"><div class="t">Recorded by the extension</div><div class="s">${ext} watches</div></div></div>${rows}
    ${groups.length ? '<p class="muted">Each file you import stays a group. <b>Hide</b> leaves its watches out of every stat without deleting them; <b>Remove</b> deletes the watches that came from that file. A watch that two files both contain belongs to the one imported first.</p>' : '<p class="muted">Nothing imported yet.</p>'}</div>`;
}


/** An on/off control drawn by the theme (a native checkbox is the OS's control). Clicking it goes through `toggled()`. */
const sw = (id: string, on: boolean, label: string, note = '') => `<div class="row sw-row"><div class="grow"><div class="t" id="${id}-l">${label}</div>${note ? `<div class="s">${note}</div>` : ''}</div><button type="button" class="switch" role="switch" id="${id}" aria-checked="${on}" aria-labelledby="${id}-l"><span></span></button></div>`;
/** A row of choices as theme buttons, the chosen one in the accent colour (instead of a drop-down). */
const choices = (name: string, label: string, list: [string, string][], cur: string) => `<div class="form" role="radiogroup" aria-label="${label}"><span class="muted lbl">${label}</span>${list.map(([v, l]) => `<button type="button" class="btn${v === cur ? ' btn-accent' : ''}" role="radio" aria-checked="${v === cur}" data-choice="${name}" data-v="${v}">${l}</button>`).join('')}</div>`;
const swatches = (name: string, label: string, list: string[], cur: string) => `<div class="form" role="radiogroup" aria-label="${label}"><span class="muted lbl">${label}</span>${list.map((c, i) => `<button type="button" class="tv-swatch" role="radio" aria-checked="${c === cur}" aria-label="${label} ${i + 1}" data-choice="${name}" data-v="${c}" style="--sw:${c}"></button>`).join('')}</div>`;

/** YouTube's own page: the app's theme on it, and the caption style. Both the app and the extension put these on YouTube. */
function youtubeLook(): string {
  const lk = state.look, c = lk.captions, pct = Math.round(((c.size - CAPTION_SIZES.min) / (CAPTION_SIZES.max - CAPTION_SIZES.min)) * 100);
  const sample = `<div class="cap-stage"><span id="capSample" style="color:${c.color};background:${rgba(c.bg, c.bgOpacity / 100)};text-shadow:${captionShadow(c.edge)};font-family:${captionFamily(c.font)};font-size:${Math.round(16 * c.size / 100)}px">This is how captions look</span></div>`;
  return `<h2>YouTube</h2><div class="card">${sw('lk-page', lk.page === 'app', 'Use this app’s look on YouTube', 'Recolours YouTube’s page, buttons and chips with the theme chosen under Appearance. Best effort: parts YouTube paints itself keep their colours.')}</div>
  <h2>Captions</h2><div class="card">${sample}
    <div class="form"><label class="lbl" for="lk-size">Size</label><input class="bt-range grow" type="range" id="lk-size" min="${CAPTION_SIZES.min}" max="${CAPTION_SIZES.max}" step="${CAPTION_SIZES.step}" value="${c.size}" style="--p:${pct}%" aria-valuetext="${c.size}%"><b id="lk-size-v">${c.size}%</b></div>
    ${choices('font', 'Font', CAPTION_FONTS, c.font)}
    ${choices('edge', 'Edge', [['none', 'None'], ['shadow', 'Shadow'], ['outline', 'Outline']], c.edge)}
    ${swatches('color', 'Text', CAPTION_TEXT_COLOURS, c.color)}
    ${swatches('bg', 'Background', CAPTION_BG_COLOURS, c.bg)}
    ${choices('bgOpacity', 'Background opacity', [0, 25, 50, 75, 100].map((v) => [String(v), `${v}%`] as [string, string]), String(c.bgOpacity))}
    <p class="muted">Applies to YouTube’s own captions (turn them on with CC in the player). <button class="btn" id="lk-reset-cap">Reset</button></p></div>`;
}

interface AppNative { adsBlocked?: () => boolean; setAdsBlocked?: (on: boolean) => void; pipAuto?: () => boolean; setPipAuto?: (on: boolean) => void }
const appNative = () => (globalThis as unknown as { TVNative?: AppNative }).TVNative;

/** Settings that only exist in the Android app (the extension leaves them to the browser). */
function appOnly(): string {
  const n = appNative();
  if (!n?.adsBlocked) return '';
  return `<h2>Ad blocking</h2><div class="card">${sw('adsOn', n.adsBlocked(), 'Block ads and trackers on YouTube', 'Filter lists run inside the app; switching it off reloads the page.')}</div>
  <h2>Picture in picture</h2><div class="card">${sw('pipOn', n.pipAuto?.() ?? true, 'Keep a video playing in a small window when I leave the app')}</div>`;
}

/** What this device can tell about itself: the app's facts (in the Android app) plus counts from the stored history, never any of its text. */
function diagInput() {
  let facts: AppFacts = { app: 'TurboViewer', version: currentVersion() };
  const n = (globalThis as unknown as { TVNative?: { diagnostics?: () => string } }).TVNative;
  try { if (n?.diagnostics) facts = { ...facts, ...(JSON.parse(n.diagnostics()) as AppFacts) }; } catch { /* keep the basics */ }
  const w = state.all, l = state.look;
  return {
    facts, watches: w.length, exact: w.filter((x) => x.exact).length,
    untitled: w.filter((x) => !x.title.trim() || x.title === x.videoId || x.title === 'Untitled').length,
    unknownChannel: w.filter((x) => x.channel === 'Unknown channel' || !x.channel.trim()).length,
    accounts: listAccounts(w).filter((a) => a.name).length, imports: state.imports.length,
    settings: { thumbnails: state.thumbs, captionSize: l.captions.size, captionStyle: l.captions.edge !== 'none' || l.captions.font !== 'default' || l.captions.color !== DEFAULT_CAPTIONS.color, pageTheme: l.page, themeKnown: !!l.theme, themeDark: l.theme?.dark ?? true, autoUpdate: state.autoUpdate },
  };
}

function diagCard(): string {
  const d = state.diag;
  return `<h2>Diagnostics</h2><div class="card">${sw('diagOn', d.on, 'Let me send a diagnostics report', 'Off by default; nothing is ever sent by itself.')}
    ${d.on ? `<div class="form"><label for="diagRepo">Send to</label><input class="input" type="text" id="diagRepo" value="${esc(d.repo)}"><label for="diagToken">Token</label><input class="input" type="password" id="diagToken" value="${esc(d.token)}" placeholder="fine-grained token, Contents: read and write" autocomplete="off"></div>
    <div class="form"><button class="btn" id="diagShow">${state.diagShow ? 'Hide the report' : 'Show exactly what would be sent'}</button><button class="btn btn-accent" id="diagSend"${d.token.trim() ? '' : ' disabled'}>Send now</button></div>
    ${state.diagMsg ? `<div class="notice" role="status">${esc(state.diagMsg)}</div>` : ''}
    ${state.diagShow ? `<pre class="muted" style="white-space:pre-wrap;overflow:auto">${esc(buildReport(diagInput()))}</pre>` : ''}
    <p class="muted">The report has counts, versions, startup timings, the shape of recent links, which parts of YouTube's page exist on each kind of page (and which still paint their own colours), and what happened when Shorts started (muted, refused, nudged). It never has a video, channel, search or account name. The token stays on this device.</p>` : ''}</div>`;
}

function appTab(): string {
  const settings = `  <h2>Appearance</h2><div class="card"><turbo-themes-picker sections="ui,theme"></turbo-themes-picker><p class="muted">Looks are built in. Nothing is downloaded and nothing is sent.</p></div>
  <h2>Settings</h2><div class="card">
    <div class="form"><label for="device">This device is called</label><input class="input" type="text" id="device" value="${esc(state.device)}" maxlength="40"></div>
    ${sw('thumbs', state.thumbs, 'Show video thumbnails', 'Loads each picture from YouTube’s image server, which tells Google which videos you are looking at; off by default.')}</div>`;
  return `${state.notice ? `<div class="notice ${state.notice.kind}" role="status">${esc(state.notice.text)}</div>` : ''}${settings}${youtubeLook()}${appOnly()}${updatesCard()}${diagCard()}`;
}

interface SyncNative { syncStart?: (sealed: string) => string; syncTake?: () => string | null; syncRunning?: () => boolean; syncStop?: () => void }
const syncNative = () => (globalThis as unknown as { TVNative?: SyncNative }).TVNative;

/** LAN sync: the phone shows an address and a code; the computer types them in. Both sides end up with every watch from both. */
function syncCard(): string {
  const y = state.sync, n = syncNative();
  const msg = y.msg ? `<div class="notice" role="status">${esc(y.msg)}</div>` : '';
  if (n?.syncStart) {
    const on = !!y.code && (n.syncRunning?.() ?? true);
    return `<h2>Sync with a computer</h2><div class="card">${on
      ? `<p>On the computer, open TurboViewer, go to Data, and type these in under <b>Sync with your phone</b>:</p><div class="sync-big"><span class="muted">Phone address</span><b>${esc(y.address)}</b><span class="muted">Code</span><b>${esc(y.code)}</b></div><p class="muted">Keep this screen open. It stops by itself after 10 minutes. Both devices end up with every watch from both.</p><div class="form"><button class="btn" id="syncStop">Stop</button></div>`
      : `<p class="muted">Both devices need to be on the same Wi-Fi. Your history goes straight from this phone to the computer, locked with a code that is made fresh each time; nothing goes through the internet.</p><div class="form"><button class="btn btn-accent" id="syncServe"${y.busy ? ' disabled' : ''}>Let a computer sync with this phone</button></div>`}${msg}</div>`;
  }
  return `<h2>Sync with your phone</h2><div class="card"><p class="muted">In the TurboViewer app on your phone, go to Settings → Data → <b>Let a computer sync with this phone</b>, then type what it shows. Both need to be on the same Wi-Fi; nothing goes through the internet.</p>
    <div class="form"><label class="lbl" for="syncAddr">Phone address</label><input class="input" type="text" id="syncAddr" value="${esc(y.addrIn)}" placeholder="192.168.1.20:8765" autocomplete="off"></div>
    <div class="form"><label class="lbl" for="syncCode">Code</label><input class="input" type="text" id="syncCode" value="${esc(y.codeIn)}" placeholder="ABCD-EFGH-JKMN" autocomplete="off" spellcheck="false"></div>
    <div class="form"><button class="btn btn-accent" id="syncNow"${y.busy ? ' disabled' : ''}>Sync now</button></div>${msg}
    <p class="muted">The browser asks once whether TurboViewer may talk to that address on your network.</p></div>`;
}

/** Merges a backup that came from the other device; returns how many watches were new. */
const mergeIncoming = (json: unknown) => serial(async () => {
  const { watches, imports } = parseBackup(json), have = new Set(state.all.map((w) => w.id)), m = mergeWatches(state.all, watches);
  await putWatches(m.merged.filter((w) => !have.has(w.id)));
  state.all = m.merged;
  state.imports = mergeImports(state.imports, imports); await saveImports();
  return m.added;
});

let syncTimer = 0;
async function phoneSyncStart(): Promise<void> {
  const n = syncNative()!, y = state.sync;
  y.busy = true; y.msg = 'Getting ready…'; render();
  const code = makeCode();
  const sealed = await seal(makeBackup(state.all, Date.now(), state.imports), code);
  const address = n.syncStart!(JSON.stringify(sealed));
  y.busy = false;
  if (!address) { y.msg = 'Sync could not start. Check that the phone is on Wi-Fi (or its hotspot is on) and try again.'; render(); return; }
  Object.assign(y, { address: address.replace(/^http:\/\//, ''), code, msg: 'Waiting for the computer…' }); render();
  clearInterval(syncTimer);
  syncTimer = window.setInterval(async () => {
    if (!(n.syncRunning?.() ?? true)) { clearInterval(syncTimer); Object.assign(y, { code: '', msg: y.msg.startsWith('Synced') ? y.msg : 'Sync stopped after 10 minutes.' }); render(); return; }
    const got = n.syncTake?.();
    if (!got) return;
    try { const added = await mergeIncoming(await unseal(JSON.parse(got) as Sealed, code)); y.msg = `Synced: ${added} new watch${added === 1 ? '' : 'es'} from the computer. The computer has everything from this phone.`; }
    catch { y.msg = 'Something arrived that this code cannot open, so it was ignored.'; }
    render();
  }, 2000);
}

async function computerSync(): Promise<void> {
  const y = state.sync, addr = normalizeAddress(y.addrIn), code = normalizeCode(y.codeIn);
  if (!addr) { y.msg = 'Type the phone address exactly as the phone shows it, like 192.168.1.20:8765.'; render(); return; }
  if (!code) { y.msg = 'The code is 12 letters and numbers, like ABCD-EFGH-JKMN.'; render(); return; }
  // the browser only lets an extension talk to an address the person allowed, and only asks during the click
  const perms = (globalThis as unknown as { chrome?: { permissions?: { request: (p: { origins: string[] }) => Promise<boolean> } }; browser?: { permissions?: { request: (p: { origins: string[] }) => Promise<boolean> } } });
  const req = (perms.browser ?? perms.chrome)?.permissions?.request;
  const host = new URL(addr).hostname;
  if (req && !(await req({ origins: [`http://${host}/*`] }).catch(() => false))) { y.msg = 'TurboViewer needs your permission to talk to the phone.'; render(); return; }
  y.busy = true; y.msg = 'Fetching from the phone…'; render();
  try {
    let res: Response;
    try { res = await fetch(addr + SYNC_PATH, { cache: 'no-store' }); } catch { throw new Error('Could not reach the phone. Check that both are on the same Wi-Fi and the sync screen is still open on the phone.'); }
    if (!res.ok) throw new Error(`The phone answered ${res.status}.`);
    let incoming: unknown;
    try { incoming = await unseal((await res.json()) as Sealed, code); } catch { throw new Error('The code does not match what the phone shows.'); }
    const added = await mergeIncoming(incoming);
    y.msg = 'Sending this computer’s history to the phone…'; render();
    const back = await seal(makeBackup(state.all, Date.now(), state.imports), code);
    const put = await fetch(addr + SYNC_PATH, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(back) }).catch(() => null);
    y.msg = put?.ok ? `Synced: ${added} new watch${added === 1 ? '' : 'es'} from the phone, and the phone now has everything from here.` : `Got ${added} new watch${added === 1 ? '' : 'es'} from the phone, but sending this computer’s history back failed.`;
    y.codeIn = '';
  } catch (e) { y.msg = (e as Error).message; }
  y.busy = false; render();
}

/** Who the history belongs to: labels the user chose (never read from Google), counted from the watches that carry them. */
function accountsCard(): string {
  const list = listAccounts(state.all);
  const rows = list.map((a) => `<div class="row"><div class="grow"><div class="t">${a.name ? esc(a.name) : 'No account assigned'}</div><div class="s">${a.count} watches</div></div><input class="input" type="text" maxlength="40" data-acct="${esc(a.name)}" value="${esc(a.name)}" placeholder="${a.name ? 'Rename' : 'Assign all to…'}" aria-label="${a.name ? 'Rename account' : 'Assign these watches to an account'}">${a.name ? `<button class="btn danger" data-acctdel="${esc(a.name)}">Delete</button>` : ''}</div>`).join('');
  return `<h2>Accounts</h2><div class="card">${rows || '<p class="muted">No watches yet.</p>'}
    <div class="form"><label for="acctLabel">Recording as</label><input class="input" type="text" id="acctLabel" value="${esc(state.account)}" maxlength="40" placeholder="e.g. Main"></div>
    <div class="form"><label for="importAccount">Files you import are assigned to</label><input class="input" type="text" id="importAccount" value="${esc(state.importAccount)}" maxlength="40" placeholder="e.g. Main"></div>
    <p class="muted">An account here is only a label you choose. New watches recorded on this device get the "Recording as" label, imported files get the other one, and each file can be changed under Imported files. Use the Accounts filter on the stats tabs to look at one account at a time. Nothing is read from your Google account.</p></div>`;
}

function data(): string {
  const exact = state.all.filter((w) => w.exact).length, est = state.all.length - exact;
  const first = state.all[0]?.ts, last = state.all[state.all.length - 1]?.ts;
  return `${state.notice ? `<div class="notice ${state.notice.kind}" role="status">${esc(state.notice.text)}</div>` : ''}
  <h2>Your data</h2><div class="card"><p><b>${state.all.length}</b> watches stored on this device: ${exact} measured by the extension, ${est} imported.${first ? ` From ${new Date(first).toDateString()} to ${new Date(last!).toDateString()}.` : ''}</p></div>
  <h2>Import Google Takeout</h2><div class="card"><p class="muted">In <a href="https://takeout.google.com" target="_blank" rel="noreferrer noopener"><u>takeout.google.com</u></a> choose only YouTube → History, with History in <b>JSON</b> format, then pick <code>watch-history.json</code> here (you can pick several). It is read on this device and never uploaded.</p>
  <div class="form"><label class="btn btn-accent file-btn">Choose watch-history.json<input type="file" id="takeout" accept=".json,application/json" multiple hidden></label></div></div>
  ${importedFiles()}
  <h2>Backup and restore</h2><div class="card">
    <div class="form"><button class="btn" id="export">Export backup</button><span class="muted">or encrypted with a passphrase:</span><input class="input" type="password" id="pass" placeholder="Passphrase" autocomplete="new-password"><button class="btn" id="exportEnc">Export encrypted</button></div>
    <div class="form"><label class="btn file-btn">Restore from a backup file<input type="file" id="restore" accept=".json,application/json" hidden></label></div>
    <p class="muted">A backup is one file with every watch. Restoring merges it in and never duplicates, so it is safe to import the same file twice, or a backup from another device.</p></div>
  ${syncCard()}
  ${accountsCard()}
  <h2>Danger zone</h2><div class="card"><button class="btn danger" id="wipe">Delete all stored history</button></div>`;
}

// ---------- rendering ----------
const accountSelect = (opt: (v: string, l: string, cur: string) => string): string => {
  const list = listAccounts(state.all);
  if (list.length < 2 && state.filter.account === 'all') return '';
  const cur = state.filter.account;
  return `<select class="input" id="account" aria-label="Account">${opt('all', 'All accounts', cur)}${list.map((a) => a.name ? opt(a.name, esc(a.name), cur) : opt(NO_ACCOUNT, 'No account', cur)).join('')}</select>`;
};
const filtersHtml = () => {
  const f = state.filter, opt = (v: string, l: string, cur: string) => `<option value="${v}"${v === cur ? ' selected' : ''}>${l}</option>`;
  return `<select class="input" id="range" aria-label="Time range">${RANGES.map((r) => opt(r.id, r.label, f.range)).join('')}${opt('custom', 'Custom…', f.range)}</select>
  ${f.range === 'custom' ? `<input class="input" type="date" id="from" value="${f.from}" aria-label="From"><input class="input" type="date" id="to" value="${f.to}" aria-label="To">` : ''}
  <select class="input" id="minMs" aria-label="Shortest watch that counts">${[[0, 'Any length'], [10_000, '10 s or more'], [30_000, '30 s or more'], [60_000, '1 min or more'], [120_000, '2 min or more']].map(([v, l]) => opt(String(v), String(l), String(f.minMs))).join('')}</select>
  <select class="input" id="kind" aria-label="Kind">${opt('all', 'All kinds', f.kind)}${opt('video', 'Videos', f.kind)}${opt('short', 'Shorts', f.kind)}${opt('live', 'Live', f.kind)}</select>
  <select class="input" id="dayPart" aria-label="Time of day">${opt('any', 'Any time of day', f.dayPart)}${opt('morning', 'Morning (5–12)', f.dayPart)}${opt('afternoon', 'Afternoon (12–17)', f.dayPart)}${opt('evening', 'Evening (17–22)', f.dayPart)}${opt('night', 'Night (22–5)', f.dayPart)}</select>
  <select class="input" id="days" aria-label="Days">${opt('all', 'Every day', f.days)}${opt('weekdays', 'Weekdays', f.days)}${opt('weekends', 'Weekends', f.days)}</select>
  ${accountSelect(opt)}
  <input class="input" type="text" id="text" placeholder="Search title or channel" value="${esc(f.text)}" aria-label="Search">
  ${activeCount(f) ? '<button class="btn" id="clear">Clear filters</button>' : ''}`;
};

function render(): void {
  $('tabs').innerHTML = TABS.map(([id, l]) => `<button role="tab" class="tab" data-tab="${id}" aria-selected="${state.tab === id}">${id === 'app' && !nativeApp() ? 'This extension' : l}</button>`).join('');
  const hasData = state.all.length > 0;
  $('filters').hidden = !hasData || state.tab === 'data' || state.tab === 'app';
  if (!$('filters').hidden && !$('filters').contains(document.activeElement)) { $('filters').innerHTML = filtersHtml(); themeSelects(); }
  const now = Date.now(), f = state.filter;
  const view = $('view');
  if (!hasData && state.tab !== 'data' && state.tab !== 'app') { view.innerHTML = empty(); return; }
  const s = state.tab === 'overview' || state.tab === 'top' || state.tab === 'activity' ? computeStats(applyKind(), filterRange(f, now), { minMs: f.minMs, now }) : null;
  view.innerHTML = updateBanner() + (state.tab === 'overview' ? overview(s!, now) : state.tab === 'top' ? top(s!) : state.tab === 'activity' ? activity(s!, now) : state.tab === 'insights' ? insightsTab(now) : state.tab === 'history' ? history(now) : state.tab === 'app' ? appTab() : data());
  if (state.tab === 'app') themeSelects();
}
const applyKind = () => filterWatches(visible(), { ...state.filter, range: 'all', minMs: 0 }); // the range and length are applied inside computeStats

function refreshFilters(): void { $('filters').innerHTML = filtersHtml(); themeSelects(); }

// ---------- actions ----------
/** Imports, restores and deletes change the whole stored history, so they run one at a time (two at once would overwrite each other). */
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => { const p = queue.then(fn, fn); queue = p.catch(() => undefined); return p; };

const notice = (kind: 'ok' | 'bad', text: string) => { state.notice = { kind, text }; render(); };
const download = (name: string, obj: unknown) => {
  const app = (globalThis as unknown as { TVNative?: { saveText?: (n: string, t: string) => void } }).TVNative;
  if (app?.saveText) { app.saveText(name, JSON.stringify(obj)); return; } // a WebView cannot save a blob: the app opens its own save dialog
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };

const applyChanged = async (changed: Watch[]) => {
  if (!changed.length) return;
  await putWatches(changed);
  const by = new Map(changed.map((w) => [w.id, w]));
  state.all = state.all.map((w) => by.get(w.id) ?? w);
};

/** Renames one account, or assigns the unassigned watches to one ("" is the unassigned group). Files that carried the old name follow. */
const renameAccount = (from: string, to: string) => serial(async () => {
  const name = cleanAccount(to);
  await applyChanged(reassign(state.all, (w) => (w.account ?? '') === from, name));
  state.imports = state.imports.map((i) => ((i.account ?? '') === from ? { ...i, account: name } : i));
  await saveImports(); render();
});

const assignFile = (importId: string, to: string) => serial(async () => {
  const name = cleanAccount(to);
  await applyChanged(reassign(state.all, (w) => w.importId === importId, name));
  state.imports = state.imports.map((i) => (i.id === importId ? { ...i, account: name } : i));
  await saveImports(); render();
});

const importTakeout = (files: FileList) => serial(async () => {
  const lines: string[] = [];
  try {
    for (const file of files) {
      const id = importIdFor(file.name, file.size);
      const r = parseTakeout(JSON.parse(await file.text()), undefined, id);
      if (state.importAccount) r.watches = r.watches.map((w) => ({ ...w, account: state.importAccount }));
      const have = new Set(state.all.map((w) => w.id)), m = mergeWatches(state.all, r.watches);
      await putWatches(m.merged.filter((w) => !have.has(w.id)));
      state.all = m.merged;
      state.imports = upsertImport(state.imports, { id, name: file.name, at: Date.now(), kind: 'takeout', ...(state.importAccount ? { account: state.importAccount } : {}) });
      await saveImports();
      const skipped = r.skipped.ads + r.skipped.noVideo + r.skipped.other;
      lines.push(`${file.name}: ${r.watches.length} watches, ${m.added} new${skipped ? `, ${skipped} ads/removed/posts skipped` : ''}`);
    }
    notice('ok', `Read ${lines.join(' · ')}`);
  } catch (e) { notice('bad', (e as Error).message); }
});

const restore = (file: File) => serial(async () => {
  try {
    let json: unknown = JSON.parse(await file.text());
    if ((json as Sealed)?.format === 'turboviewer-sealed') {
      const pass = prompt('This backup is encrypted. Passphrase:');
      if (pass === null) return;
      json = await unseal(json as Sealed, pass);
    }
    const { watches, imports, dropped } = parseBackup(json), have = new Set(state.all.map((w) => w.id)), m = mergeWatches(state.all, watches);
    await putWatches(m.merged.filter((w) => !have.has(w.id)));
    state.all = m.merged;
    state.imports = mergeImports(state.imports, imports); await saveImports();
    notice('ok', `Restored: ${m.added} new watches added${dropped ? `, ${dropped} unreadable entries ignored` : ''}.`);
  } catch (e) { notice('bad', (e as Error).message); }
});

const saveLook = () => setMeta('look', state.look);

/** A switch was flipped. */
async function toggled(id: string, on: boolean): Promise<void> {
  if (id === 'autoUpdate') { state.autoUpdate = on; await setMeta('autoUpdate', on); }
  else if (id === 'thumbs') { state.thumbs = on; await setMeta('thumbs', on); }
  else if (id === 'diagOn') { state.diag.on = on; await setMeta('diag', state.diag); render(); }
  else if (id === 'pipOn') appNative()?.setPipAuto?.(on);
  else if (id === 'adsOn') appNative()?.setAdsBlocked?.(on);
  else if (id === 'lk-page') { state.look.page = on ? 'app' : 'off'; await saveLook(); }
}

/** A caption choice (font, edge, colours, opacity, size). */
async function setCaption(k: string, v: string): Promise<void> {
  const c = state.look.captions;
  if (k === 'size' || k === 'bgOpacity') (c as unknown as Record<string, number>)[k] = Number(v);
  else if (k === 'font' || k === 'edge' || k === 'color' || k === 'bg') (c as unknown as Record<string, string>)[k] = v;
  else return;
  state.look = normalizeLook(state.look);
  await saveLook(); render();
}

/** The engine theme on this page, as colours YouTube's page and the app's dock can use: stored in the look whenever it changes. */
async function themeChanged(t: ThemeTokens): Promise<void> {
  if (JSON.stringify(t) === JSON.stringify(state.look.theme)) return;
  state.look.theme = t;
  await saveLook();
}

function wire(): void {
  document.addEventListener('click', async (e) => {
    const sw = (e.target as HTMLElement).closest<HTMLElement>('[role=switch]');
    if (sw?.id) { const on = sw.getAttribute('aria-checked') !== 'true'; sw.setAttribute('aria-checked', String(on)); await toggled(sw.id, on); return; }
    const ch = (e.target as HTMLElement).closest<HTMLElement>('[data-choice]');
    if (ch) { await setCaption(ch.dataset.choice!, ch.dataset.v!); return; }
    const t = (e.target as HTMLElement).closest<HTMLElement>('#syncServe,#syncStop,#syncNow,#updCheck,#updNow,#updCopy,#updRetry,#updApk,#updPick,#updInstall,[data-tab],[data-go],[data-kind],[data-by],[data-metric],[data-del],[data-imp-hide],[data-imp-del],[data-acctdel],#lk-reset-cap,#diagShow,#diagSend,#more,#export,#exportEnc,#wipe,#clear');
    if (!t) return;
    const d = t.dataset;
    if (t.id === 'syncServe') { await phoneSyncStart(); return; }
    if (t.id === 'syncStop') { syncNative()?.syncStop?.(); clearInterval(syncTimer); Object.assign(state.sync, { code: '', msg: '' }); render(); return; }
    if (t.id === 'syncNow') { await computerSync(); return; }
    if (d.tab || d.go) { state.tab = (d.tab ?? d.go) as Tab; state.notice = null; render(); $('view').focus({ preventScroll: true }); }
    else if (d.kind) { state.top.kind = d.kind as 'channels' | 'videos'; render(); }
    else if (d.by) { state.top.by = d.by as 'plays' | 'ms'; render(); }
    else if (d.impHide) { state.imports = state.imports.map((i) => (i.id === d.impHide ? { ...i, hidden: !i.hidden } : i)); await saveImports(); render(); }
    else if (d.acctdel !== undefined) {
      const n = state.all.filter((w) => (w.account ?? '') === d.acctdel).length;
      if (confirm(`Delete the ${n} watches of the account "${d.acctdel}"? This cannot be undone.`)) {
        await serial(async () => { await removeWatches(state.all.filter((w) => (w.account ?? '') === d.acctdel).map((w) => w.id)); state.all = state.all.filter((w) => (w.account ?? '') !== d.acctdel); if (state.filter.account === d.acctdel) state.filter.account = 'all'; });
        notice('ok', `Deleted the account "${d.acctdel}" and its ${n} watches.`);
      }
    }
    else if (t.id === 'diagShow') { state.diagShow = !state.diagShow; render(); }
    else if (t.id === 'diagSend') {
      state.diagMsg = 'Sending…'; render();
      try { const path = await sendReport(state.diag.repo, state.diag.token, buildReport(diagInput())); state.diagMsg = `Sent: ${path}`; } catch (err) { state.diagMsg = `Not sent: ${(err as Error).message}`; }
      render();
    }
    else if (t.id === 'lk-reset-cap') { state.look.captions = { ...DEFAULT_CAPTIONS }; await saveLook(); render(); }
    else if (d.impDel) {
      const g = groupImports(state.all, state.imports).find((x) => x.id === d.impDel);
      if (g && confirm(`Remove ${g.count} watches that came from "${g.name}"? Watches the extension recorded are not touched.`)) {
        await serial(async () => { const r = removeImport(state.all, state.imports, d.impDel!); await removeWatches(state.all.filter((w) => w.importId === d.impDel).map((w) => w.id)); state.all = r.watches; state.imports = r.infos; await saveImports(); });
        notice('ok', `Removed the file "${g.name}" and its ${g.count} watches.`);
      }
    }
    else if (t.id === 'updCheck') { state.updateBusy = true; state.updateMsg = 'Checking…'; render(); state.update = await checkNow(); state.updateBusy = false; state.updateMsg = state.update.error ? '' : isUpdate(state.update) ? '' : 'You are up to date.'; render(); }
    else if (t.id === 'updNow' && isUpdate(state.update)) { state.updateBusy = true; state.updateProblem = ''; render(); try { await installViaHelper((m) => { state.updateMsg = m; render(); }); } catch (err) { state.updateMsg = (err as Error).message; } state.updateBusy = false; render(); }
    else if (t.id === 'updCopy' && isUpdate(state.update)) { try { await navigator.clipboard.writeText(installCommand(state.update.latest)); state.copied = true; } catch { state.updateMsg = 'Copying was blocked: select the command and copy it.'; } render(); }
    else if (t.id === 'updRetry') { state.updateMsg = 'Looking for the helper…'; render(); state.helper = await helperInfo(); state.updateMsg = state.helper ? '' : 'The helper was not found. Run the command, then restart the browser if it still is not found.'; render(); }
    else if (t.id === 'updApk' && isUpdate(state.update) && state.update.latest.apkUrl) { state.updateMsg = 'Downloading… Android will ask you to confirm the install when it is ready.'; render(); nativeApp()!.installUpdate(state.update.latest.apkUrl); }
    else if (t.id === 'updPick') { try { await pickFolder(); state.folder = await storedFolderName(); state.updateMsg = ''; } catch (err) { if ((err as Error).name !== 'AbortError') state.updateMsg = (err as Error).message; } render(); }
    else if (t.id === 'updInstall' && isUpdate(state.update)) {
      state.updateBusy = true; render();
      try { await installUpdate(state.update.latest, (m) => { state.updateMsg = m; render(); }); } catch (err) { state.updateMsg = (err as Error).message; state.updateBusy = false; render(); }
    }
    else if (d.metric) { state.metric = d.metric as 'plays' | 'ms'; render(); }
    else if (d.del) {
      const w = state.all.find((x) => x.id === d.del);
      if (!confirm(`Delete this watch?\n\n${w ? `${w.title} · ${w.channel}\n${new Date(w.ts).toLocaleString()}` : ''}\n\nIt is removed from your history on this device. A backup you made earlier still has it.`)) return;
      await serial(async () => { await removeWatches([d.del!]); state.all = state.all.filter((w) => w.id !== d.del); }); render();
    }
    else if (t.id === 'more') { state.historyLimit += 200; render(); }
    else if (t.id === 'clear') { state.filter = { ...DEFAULT_FILTER, range: state.filter.range, minMs: state.filter.minMs }; await saveFilter(); refreshFilters(); render(); }
    else if (t.id === 'export') download(`turboviewer-backup-${new Date().toISOString().slice(0, 10)}.json`, makeBackup(state.all, Date.now(), state.imports));
    else if (t.id === 'exportEnc') {
      const pass = ($('pass') as HTMLInputElement).value;
      if (pass.length < 8) return notice('bad', 'Choose a passphrase of at least 8 characters.');
      download(`turboviewer-backup-${new Date().toISOString().slice(0, 10)}.sealed.json`, await seal(makeBackup(state.all, Date.now(), state.imports), pass));
    } else if (t.id === 'wipe') {
      if (confirm('Delete every stored watch on this device? Export a backup first if you want to keep it.')) { await serial(async () => { await clearWatches(); state.all = []; state.imports = []; await saveImports(); }); notice('ok', 'All history deleted.'); }
    }
  });
  document.addEventListener('change', async (e) => {
    const el = e.target as HTMLInputElement & HTMLSelectElement, id = el.id, f = state.filter;
    if (id === 'takeout' && el.files?.length) { await importTakeout(el.files); el.value = ''; return; }
    if (id === 'restore' && el.files?.[0]) { await restore(el.files[0]); el.value = ''; return; }
    if (id === 'account' && el.closest('#filters')) { f.account = el.value; await saveFilter(); refreshFilters(); render(); return; }
    if (id === 'lk-size') { await setCaption('size', el.value); return; }
    if (id === 'diagRepo') { state.diag.repo = el.value.trim(); await setMeta('diag', state.diag); return; }
    if (id === 'diagToken') { state.diag.token = el.value.trim(); await setMeta('diag', state.diag); render(); return; }
    if (id === 'acctLabel') { state.account = cleanAccount(el.value); await setMeta('account', state.account); return; }
    if (id === 'importAccount') { state.importAccount = cleanAccount(el.value); await setMeta('importAccount', state.importAccount); return; }
    if (el.dataset?.acct !== undefined) { await renameAccount(el.dataset.acct, el.value); return; }
    if (el.dataset?.impacct !== undefined) { await assignFile(el.dataset.impacct, el.value); return; }
    if (id === 'syncAddr') { state.sync.addrIn = el.value; return; }
    if (id === 'syncCode') { state.sync.codeIn = el.value; return; }
    if (id === 'device') { state.device = el.value.trim() || 'This browser'; await setMeta('device', state.device); return; }
    if (id === 'range') f.range = el.value as Filter['range'];
    else if (id === 'from') f.from = el.value; else if (id === 'to') f.to = el.value;
    else if (id === 'minMs') f.minMs = Number(el.value);
    else if (id === 'kind') f.kind = el.value as Filter['kind'];
    else if (id === 'dayPart') f.dayPart = el.value as Filter['dayPart'];
    else if (id === 'days') f.days = el.value as Filter['days'];
    else return;
    await saveFilter(); refreshFilters(); render();
  });
  let timer = 0;
  document.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.id === 'lk-size') { // live while dragging: the sample and the label follow, the setting is saved on change
      const v = Number(el.value), s = $('capSample'), l = $('lk-size-v');
      el.style.setProperty('--p', `${Math.round(((v - CAPTION_SIZES.min) / (CAPTION_SIZES.max - CAPTION_SIZES.min)) * 100)}%`);
      if (s) s.style.fontSize = `${Math.round(16 * v / 100)}px`;
      if (l) l.textContent = `${v}%`;
      return;
    }
    if (el.id !== 'text') return;
    state.filter.text = el.value; clearTimeout(timer);
    timer = window.setTimeout(async () => { await saveFilter(); render(); }, 200);
  });
}

(async () => {
  await load(); wire();
  watchThemeTokens((t) => { void themeChanged(t); });
  const q = new URLSearchParams(location.search).get('tab') as Tab | null;
  if (q && TABS.some(([id]) => id === q)) state.tab = q;
  render();
  // an update check when the page opens, at most every 12 hours, only if it is switched on
  if (state.autoUpdate && (!state.update || Date.now() - state.update.checkedAt > 12 * 3_600_000)) checkNow().then((u) => { state.update = u; render(); }).catch(() => undefined);
  // the extension may record while this page is open: pick up new watches when the tab is shown again
  // live: the background tells every open stats page when it stored something; refresh at most every 3 seconds, and not while a text box has focus
  let pending = false, last = 0;
  const live = async () => {
    if (pending || document.visibilityState !== 'visible' || state.tab === 'data') return;
    pending = true;
    const wait = Math.max(0, 3000 - (Date.now() - last));
    await new Promise((r) => setTimeout(r, wait));
    state.all = dropTakeoutTwins(await allWatches()); last = Date.now(); pending = false;
    if (!(document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'text')) render();
  };
  // the Android app calls this when it stored a watch and when the stats view is shown (there is no BroadcastChannel between its two WebViews)
  (window as unknown as { __tvChanged?: () => void }).__tvChanged = () => { void live(); };
  try { new BroadcastChannel('turboviewer').onmessage = () => { void live(); }; } catch { /* the page then refreshes when shown again */ }
  // the "watching now" banner has to go away by itself
  setInterval(() => { if (document.querySelector('.live') && state.tab !== 'data') void live(); }, 5000);
  document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible') { state.all = dropTakeoutTwins(await allWatches()); render(); } });
  void DAY;
})();
