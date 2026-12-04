// 会话来源过滤 — renderer module.
//
// PI-Desktop has no sidebar slot and no session-list filter API, so this module
// works on the sidebar the way a stylesheet would: it marks the rows that should
// disappear with one attribute, hides them with a style element it mounts
// itself, and adds a filter button to every project header.
//
// Row identity comes from the host's own contract:
//   PI-Desktop sessions   id is a uuid
//   native Pi sessions    id starts with "native-pi:"   (the rows badged "Pi")
//   remote host sessions  id starts with "remote:"
// `data-sidebar-session-row` carries exactly that id.
//
// Time buckets come from the host's own group headers: the rows above the first
// header are the newest bucket, and every header names the bucket below it.
//
// The menu is an allow-list: the checked keys say what stays visible. No key
// checked means "全部显示".
//
// Per-project filters are keyed by the host's project identifier (normally
// the normalized path). Unmatched rows use the default filter.

const ATTR = 'data-pi-session-filter';
const HIDDEN = 'hidden';

const ROW_SELECTOR = '[data-sidebar-session-row]';
const SIDEBAR_SELECTOR = '.sidebar-surface';
const LIST_SELECTOR = '.sidebar-session-group-list';
const TIME_HEADER_SELECTOR = '.sidebar-time-group-header';
const TIME_HEADER_CLASS = 'sidebar-time-group-header';
const GROUP_SELECTOR = '.sidebar-session-group';
const PROJECT_KEY_ATTR = 'data-sidebar-project-group';
const PROJECT_HEADER_SELECTOR = '.sidebar-session-group-header';
const PROJECT_TITLE_SELECTOR = '.sidebar-session-group-title';
const BODY_SELECTOR = '.sidebar-body';
const RECENT_SELECTOR = '.sidebar-standalone-sessions[data-sidebar-session-section="temporary"]';
const RECENT_LIST = '.sidebar-session-group-body.standalone';
const BELOW_ATTR = 'data-pi-filter-recent-below';
const RECENT_ATTR = 'data-pi-filter-recent';
const RECENT_HEIGHT_VAR = '--pi-filter-recent-height';
const RESIZE_CLASS = 'pi-filter-recent-resize';
const ORDER_CLASS = 'pi-filter-recent-order';
const RECENT_DEFAULT_HEIGHT = 150;
const RECENT_MIN_HEIGHT = 30;
const RECENT_MAX_HEIGHT = 1200;

const BUTTON_CLASS = 'pi-session-filter-button';
const MENU_CLASS = 'pi-session-filter-menu';
const MENU_KEY_ATTR = 'data-pi-filter-key';
const MENU_ACTION_ATTR = 'data-pi-filter-action';
const STYLE_ATTR = 'data-pi-session-filter-style';

const NATIVE_PI_PREFIX = 'native-pi:';
const REMOTE_PREFIX = 'remote:';

// Remote project groups are the one group kind the host renders without a key
// attribute. Their title is the only stable name they have, so a set saved for
// one is filed under that name.
const TITLE_KEY_PREFIX = 'title:';

// The host's own group labels, copied from PI-Desktop 0.20.1's locale bundles
// (en, zh-CN, zh-TW, de, es, fr, ko, pt-BR, tr). Matching the union means the
// time filter works whatever the app's language is.
const BUCKET_LABELS = {
  yesterday: ['Yesterday', '昨天', 'Ayer', 'Dün', 'Ontem', 'Hier', '어제', 'Gestern'],
  week: [
    'Previous 7 days',
    '近 7 天',
    'Anterior 7 días',
    'Önceki 7 gün',
    'Últimos 7 dias',
    '7 jours précédents',
    '최근 7일',
    'Vorherige 7 Tage',
  ],
  fortnight: [
    'Previous 14 days',
    '近 14 天',
    'Anterior 14 dias',
    'Önceki 14 gün',
    'Últimos 14 dias',
    'Précédent 14 jours',
    '최근 14일',
    'Vorherige 14 Tage',
  ],
  archived: ['Older', '更早', 'Anterior', 'Daha eski', 'Mais antigos', 'Plus ancien', '이전', 'Älter'],
};

const TIME_KEYS = new Set(['newest', 'week', 'fortnight', 'older']);
// "最新" covers the two newest buckets: the host renders today without a header
// and yesterday under its own.
const BUCKET_KEY = {
  newest: 'newest',
  yesterday: 'newest',
  week: 'week',
  fortnight: 'fortnight',
  archived: 'older',
};

const FILTER_KEYS = new Set(['desktop', 'pi', 'newest', 'week', 'fortnight', 'older']);

const MENU_TITLE = '过滤会话';
// Three groups, divided like the host's own sort menu. The first group is the
// "no filter" row, so it carries the empty key.
const MENU_GROUPS = [
  [{ key: '', label: '全部显示' }],
  [
    { key: 'desktop', label: 'PI-Desktop 原生会话' },
    { key: 'pi', label: 'Pi 会话' },
  ],
  [
    { key: 'newest', label: '最新' },
    { key: 'week', label: '近 7 天' },
    { key: 'fortnight', label: '近 14 天' },
    { key: 'older', label: '更早' },
  ],
];
// The last group acts on the stored sets rather than on the boxes: one row hands
// this project's set to every project, the other drops this project's own set.
const MENU_ACTIONS = [
  { action: 'all', label: '应用到全部项目' },
  { action: 'default', label: '跟随默认' },
];

const DEFAULT_FILTERS = 'desktop';

const DEFAULT_CONFIG = Object.freeze({
  filters: DEFAULT_FILTERS,
  projectFilters: Object.freeze({}),
  hideRemote: false,
  hideEmptyTimeGroups: true,
  extraPrefixes: '',
  recentHeight: 0,
  recentBelowProjects: false,
});

// Re-scanning is throttled: the chat surface mutates on every streamed token,
// and one pass is cheap but not free.
const MUTATION_THROTTLE_MS = 120;
// Settings are read through the plugin process; a slow poll keeps the switches
// live without needing a plugin reload.
const CONFIG_POLL_MS = 2500;

// Lucide's `filter` glyph, the same shape and stroke weight the host's own
// header buttons use.
const FUNNEL_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
  '<path d="M22 3H2l8 9.46V19l4 2v-8.54z"/></svg>';
const STYLE = `
[${ATTR}="${HIDDEN}"] { display: none !important; }
/* Same box, colour and reveal-on-hover behaviour as the host's own project
   header buttons (see .sidebar-session-group-add / .thread-item-more). */
.${BUTTON_CLASS} {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-2xs, 4px);
  background: transparent;
  color: var(--ds-text-muted, currentColor);
  opacity: 0;
  pointer-events: none;
  cursor: pointer;
  transition: opacity 0.12s ease, background 0.12s ease, color 0.12s ease;
}
.sidebar-session-group-header:hover .${BUTTON_CLASS},
.sidebar-session-group-header:focus-within .${BUTTON_CLASS} {
  opacity: 1;
  pointer-events: auto;
}
/* A filter that hides sessions should not be invisible; it stays as a faint
   accent ghost until the header is hovered. */
.${BUTTON_CLASS}[data-pi-filter-active="true"] {
  opacity: 0.45;
  pointer-events: auto;
  color: var(--ds-accent, currentColor);
}
.sidebar-session-group-header:hover .${BUTTON_CLASS}[data-pi-filter-active="true"] {
  opacity: 1;
}
.${BUTTON_CLASS}:hover { background: var(--ds-bg-hover, rgba(127, 127, 127, 0.18)); }
/* The host's own divider is a 6px spacer with no line; draw one. */
.${MENU_CLASS} .sidebar-popover-divider {
  height: 1px;
  margin: 6px 0;
  background: var(--ds-border-subtle, rgba(127, 127, 127, 0.35));
}
.${MENU_CLASS} { position: fixed; z-index: 60; }
/* The title names the project the set belongs to, and project names can be
   long. */
.${MENU_CLASS} .sidebar-popover-title {
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.${MENU_CLASS} [${MENU_ACTION_ATTR}] { color: var(--ds-text-muted, currentColor); }
.sidebar-body[${BELOW_ATTR}] > [data-sidebar-section="projects"],
.sidebar-body[${BELOW_ATTR}] > .sidebar-session-groups { order: 0; }
.sidebar-body[${BELOW_ATTR}] > [${RECENT_ATTR}] { order: 1; }
.sidebar-body[${BELOW_ATTR}] > .sidebar-footer { order: 2; }
[${RECENT_ATTR}] { display: flex; flex-direction: column; flex: 0 1 auto; }
[${RECENT_ATTR}] > ${RECENT_LIST} {
  box-sizing: border-box;
  min-height: ${RECENT_MIN_HEIGHT}px;
  max-height: max(${RECENT_MIN_HEIGHT}px, min(var(${RECENT_HEIGHT_VAR}), 42vh)) !important;
  overflow-y: auto;
}
.sidebar-body[${BELOW_ATTR}] .${RESIZE_CLASS} { order: -1; }
.${RESIZE_CLASS} {
  flex: 0 0 12px; display: grid; place-items: center; width: 100%;
  padding: 0; border: 0; border-radius: 4px; background: transparent;
  color: var(--ds-text-muted, currentColor); cursor: ns-resize;
  touch-action: none; user-select: none; -webkit-app-region: no-drag;
}
.${RESIZE_CLASS}::before { content: ''; width: 28px; height: 2px; border-radius: 2px; background: currentColor; opacity: 0.55; }
.${RESIZE_CLASS}:hover, .${RESIZE_CLASS}:focus-visible, .${RESIZE_CLASS}[data-dragging] {
  color: var(--ds-accent, currentColor); background: var(--ds-bg-hover, transparent);
}
.sidebar-toolbar-actions > .${ORDER_CLASS}, .${ORDER_CLASS} {
  display: inline-flex; align-items: center; justify-content: center;
  width: 24px; height: 24px; padding: 0; border: 0; border-radius: 4px;
  background: transparent; color: var(--ds-text-muted, currentColor);
  cursor: pointer; opacity: 1; pointer-events: auto; -webkit-app-region: no-drag;
}
.${ORDER_CLASS}:hover { background: var(--ds-bg-hover, transparent); color: var(--ds-text-primary, currentColor); }
.${MENU_CLASS} button:disabled { opacity: 0.5; cursor: default; }
.${MENU_CLASS} .pi-filter-time-note { padding: 2px 8px; font-size: 11px; color: var(--ds-text-muted, currentColor); }
`;

let host = null;
let config = { ...DEFAULT_CONFIG };
let disposers = [];
let observer = null;
let pollTimer = null;
let scanTimer = null;
let menuElement = null;
let menuAnchor = null;
let menuProjectKey = null;
let recentLayout = null;
let configRevision = 0;
let pendingWrites = 0;
let writeQueue = Promise.resolve();

function parsePrefixes(value) {
  return String(value ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function parseFilters(value) {
  const keys = new Set();
  for (const part of String(value ?? '').split(',')) {
    const key = part.trim();
    if (FILTER_KEYS.has(key)) keys.add(key);
  }
  return keys;
}

// One spelling of "a filter set" for both the default and the per-project
// values: the checked keys in menu order, `''` for 全部显示, and the default set
// for anything unrecognisable.
export function normalizeFilters(value) {
  const keys = [];
  for (const part of String(value ?? '').split(',')) {
    const key = part.trim();
    if (FILTER_KEYS.has(key) && !keys.includes(key)) keys.push(key);
  }
  if (keys.length > 0) return keys.join(',');
  return String(value ?? '').trim() === '' ? '' : DEFAULT_FILTERS;
}

// Project sets are stored as one JSON object: { "<project key>": "<filter set>" }.
// A key that is present wins even when its value is empty, so "this project
// shows everything" and "this project follows the default" stay different
// states.
export function parseProjectFilters(value) {
  let raw = value;
  if (typeof raw === 'string') {
    if (!raw.trim()) return {};
    try {
      raw = JSON.parse(raw);
    } catch (error) {
      return {};
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, entry] of Object.entries(raw)) {
    const name = String(key).trim();
    if (!name || typeof entry !== 'string') continue;
    out[name] = normalizeFilters(entry);
  }
  return out;
}

// Sorted keys, so two maps that mean the same thing compare equal.
export function stringifyProjectFilters(map) {
  const source = map && typeof map === 'object' ? map : {};
  const out = {};
  for (const key of Object.keys(source).sort()) out[key] = normalizeFilters(source[key]);
  return JSON.stringify(out);
}

export function filtersForProject(cfg, projectKey) {
  const sets = cfg && cfg.projectFilters ? cfg.projectFilters : {};
  if (projectKey && Object.prototype.hasOwnProperty.call(sets, projectKey)) return sets[projectKey];
  return cfg && typeof cfg.filters === 'string' ? cfg.filters : DEFAULT_FILTERS;
}

function normalizeConfig(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const pick = (key, fallback) => (typeof source[key] === 'boolean' ? source[key] : fallback);
  return {
    filters: typeof source.filters === 'string' ? source.filters : DEFAULT_CONFIG.filters,
    projectFilters: parseProjectFilters(source.projectFilters),
    hideRemote: pick('hideRemote', DEFAULT_CONFIG.hideRemote),
    hideEmptyTimeGroups: pick('hideEmptyTimeGroups', DEFAULT_CONFIG.hideEmptyTimeGroups),
    extraPrefixes:
      typeof source.extraPrefixes === 'string' ? source.extraPrefixes : DEFAULT_CONFIG.extraPrefixes,
    recentHeight: typeof source.recentHeight === 'number' && source.recentHeight > 0 && Number.isFinite(source.recentHeight)
      ? Math.max(RECENT_MIN_HEIGHT, Math.min(RECENT_MAX_HEIGHT, Math.round(source.recentHeight))) : 0,
    recentBelowProjects: source.recentBelowProjects === true,
  };
}

function sameConfig(a, b) {
  return (
    a.filters === b.filters &&
    stringifyProjectFilters(a.projectFilters) === stringifyProjectFilters(b.projectFilters) &&
    a.hideRemote === b.hideRemote &&
    a.hideEmptyTimeGroups === b.hideEmptyTimeGroups &&
    a.extraPrefixes === b.extraPrefixes &&
    a.recentHeight === b.recentHeight &&
    a.recentBelowProjects === b.recentBelowProjects
  );
}

function bucketOf(label) {
  const text = String(label ?? '').trim();
  if (!text) return null;
  for (const [bucket, labels] of Object.entries(BUCKET_LABELS)) {
    if (labels.includes(text)) return bucket;
  }
  return null;
}

function bucketKey(bucket) {
  return typeof bucket === 'string' && BUCKET_KEY[bucket] ? BUCKET_KEY[bucket] : null;
}

// Exported for the offline harness: pure decisions, no DOM.
export function shouldHideSession(id, bucket, cfg = DEFAULT_CONFIG, filters = cfg.filters) {
  if (typeof id !== 'string' || !id) return false;
  if (parsePrefixes(cfg.extraPrefixes).some((prefix) => id.startsWith(prefix))) return true;

  const keys = parseFilters(filters);
  if (keys.size === 0) return cfg.hideRemote === true && id.startsWith(REMOTE_PREFIX);

  const key = bucketKey(bucket);
  const timeMatch = key !== null && keys.has(key);

  // Remote rows carry no source label, so only the separate switch and the time
  // labels speak for them.
  if (id.startsWith(REMOTE_PREFIX)) {
    if (cfg.hideRemote) return true;
    if (key === null) return false;
    return !timeMatch;
  }

  // Everything else: shown when its source or its time bucket is checked.
  if (keys.has(id.startsWith(NATIVE_PI_PREFIX) ? 'pi' : 'desktop')) return false;
  return !timeMatch;
}

function setHidden(element, hidden) {
  if (hidden) {
    if (element.getAttribute(ATTR) !== HIDDEN) element.setAttribute(ATTR, HIDDEN);
    return;
  }
  if (element.hasAttribute(ATTR)) element.removeAttribute(ATTR);
}

function sidebarScope() {
  return document.querySelector(SIDEBAR_SELECTOR);
}

// The compact list introduced before 0.24 has Recent and Projects as direct
// siblings and keeps the footer in the same scroll area, unlike 0.20.
function modernBody(scope) {
  const body = scope?.querySelector(BODY_SELECTOR);
  return body?.querySelector(':scope > .sidebar-footer') ? body : null;
}

function projectHasTimeBuckets(section) {
  return !modernBody(section?.closest(SIDEBAR_SELECTOR)) || Boolean(section?.querySelector(TIME_HEADER_SELECTOR));
}

function usableFilters(filters, hasTime) {
  return hasTime ? filters : [...parseFilters(filters)].filter((key) => !TIME_KEYS.has(key)).join(',');
}

function projectSelection(cfg, section) {
  const key = projectKeyOf(section);
  // New remote keys are JSON tuples, while local project keys are paths.
  const legacyKey = key?.startsWith('["') ? `${TITLE_KEY_PREFIX}${groupLabel(section)}` : null;
  const sets = cfg.projectFilters;
  const selected = [key, legacyKey].find((candidate) => candidate && Object.hasOwn(sets, candidate));
  return { filters: selected ? sets[selected] : cfg.filters, selected, legacyKey };
}

function groupLabel(section) {
  const title = section?.querySelector(PROJECT_TITLE_SELECTOR);
  return (title?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

// The key a project's set is filed under: the host's own project key when the
// group has one, the visible name otherwise.
function projectKeyOf(section) {
  if (!section) return null;
  const own = section.getAttribute(PROJECT_KEY_ATTR);
  if (own) return own;
  const label = groupLabel(section);
  return label ? `${TITLE_KEY_PREFIX}${label}` : null;
}

// Match duplicate Recent rows by the actual session id, not by a project
// display name (two paths can share a name). Only rendered rows are known.
// One pass over every session list: a row's bucket is the last header above it.
function collectBuckets(scope) {
  const buckets = new Map();
  for (const list of scope.querySelectorAll(LIST_SELECTOR)) {
    if (modernBody(scope) && !list.querySelector(TIME_HEADER_SELECTOR)) continue;
    let bucket = 'newest';
    for (const node of list.children) {
      if (node.classList.contains(TIME_HEADER_CLASS)) {
        bucket = bucketOf(node.textContent);
        continue;
      }
      if (node.matches(ROW_SELECTOR)) buckets.set(node, bucket);
    }
  }
  return buckets;
}

function applyRows(scope, cfg) {
  const buckets = collectBuckets(scope);
  const rows = scope.querySelectorAll(ROW_SELECTOR);
  const modern = modernBody(scope);
  const byId = new Map();
  if (modern) {
    for (const row of rows) {
      const section = row.closest(GROUP_SELECTOR);
      if (section) byId.set(row.getAttribute('data-sidebar-session-row'), section);
    }
  }
  let hidden = 0;
  for (const row of rows) {
    const id = row.getAttribute('data-sidebar-session-row') ?? '';
    const section = row.closest(GROUP_SELECTOR) ?? (row.closest(RECENT_SELECTOR) ? byId.get(id) : null);
    const { filters } = projectSelection(cfg, section);
    const bucket = buckets.get(row);
    const hide = shouldHideSession(id, bucket, cfg, usableFilters(filters, !modern || Boolean(bucket)));
    if (hide) hidden += 1;
    setHidden(row, hide);
  }
  return { total: rows.length, hidden };
}

// A time header owns the siblings up to the next time header. If every session
// under it is hidden, the header itself is noise.
function applyTimeHeaders(scope, cfg) {
  for (const header of scope.querySelectorAll(TIME_HEADER_SELECTOR)) {
    if (!cfg.hideEmptyTimeGroups) {
      setHidden(header, false);
      continue;
    }
    let sawRow = false;
    let hasVisibleRow = false;
    let sibling = header.nextElementSibling;
    while (sibling && !sibling.classList.contains(TIME_HEADER_CLASS)) {
      if (sibling.matches(ROW_SELECTOR)) {
        sawRow = true;
        if (sibling.getAttribute(ATTR) !== HIDDEN) {
          hasVisibleRow = true;
          break;
        }
      }
      sibling = sibling.nextElementSibling;
    }
    // Only a header whose rows were actually seen can be judged empty; an
    // unexpected layout is left alone rather than hidden by mistake.
    setHidden(header, sawRow && !hasVisibleRow);
  }
}

function clampRecentHeight(height) {
  const ceiling = Math.min(RECENT_MAX_HEIGHT, Math.floor(window.innerHeight * 0.42));
  return Math.max(RECENT_MIN_HEIGHT, Math.min(ceiling, Math.round(height)));
}

function mountRecentLayout(body, section, list, toolbar) {
  const handle = document.createElement('div');
  handle.className = RESIZE_CLASS;
  handle.tabIndex = 0;
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'horizontal');
  handle.setAttribute('aria-label', '调整最近会话高度');
  handle.setAttribute('aria-valuemin', String(RECENT_MIN_HEIGHT));
  handle.title = '拖动调整最近会话高度 · 双击恢复默认';

  const order = document.createElement('button');
  order.type = 'button';
  order.className = ORDER_CLASS;
  order.textContent = '↕';
  order.addEventListener('click', (event) => {
    event.stopPropagation();
    closeMenu();
    updateRecent({ recentBelowProjects: !config.recentBelowProjects });
  });
  toolbar.append(order);
  section.append(handle);

  let drag = null;
  const preferred = () => clampRecentHeight(config.recentHeight || RECENT_DEFAULT_HEIGHT);
  const measured = () => list.getBoundingClientRect().height || preferred();
  const paint = () => {
    const below = config.recentBelowProjects;
    const height = drag?.height ?? preferred();
    body.toggleAttribute(BELOW_ATTR, below);
    section.setAttribute(RECENT_ATTR, '');
    section.style.setProperty(RECENT_HEIGHT_VAR, `${height}px`);
    handle.setAttribute('aria-valuenow', String(height));
    handle.setAttribute('aria-valuemax', String(clampRecentHeight(RECENT_MAX_HEIGHT)));
    order.title = below ? '将最近会话移到项目上方' : '将最近会话移到项目下方';
    order.setAttribute('aria-label', order.title);
  };

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || drag) return;
    event.preventDefault();
    closeMenu();
    handle.focus({ preventScroll: true });
    drag = { id: event.pointerId, y: event.clientY, start: measured(), height: preferred(), moved: false };
    handle.setAttribute('data-dragging', '');
    handle.setPointerCapture?.(event.pointerId);
  });
  handle.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const delta = event.clientY - drag.y;
    if (!drag.moved && Math.abs(delta) < 2) return;
    drag.moved = true;
    drag.height = clampRecentHeight(drag.start + (config.recentBelowProjects ? -delta : delta));
    paint();
  });
  function finish(event, commit) {
    if (!drag || event.pointerId !== drag.id) return;
    const { moved, height } = drag;
    drag = null;
    handle.removeAttribute('data-dragging');
    if (commit && moved) updateRecent({ recentHeight: height });
    else paint();
  }
  handle.addEventListener('pointerup', (event) => finish(event, true));
  handle.addEventListener('pointercancel', (event) => finish(event, false));
  handle.addEventListener('lostpointercapture', (event) => finish(event, false));
  handle.addEventListener('dblclick', () => updateRecent({ recentHeight: 0 }));
  handle.addEventListener('keydown', (event) => {
    let height;
    switch (event.key) {
      case 'Home': height = RECENT_MIN_HEIGHT; break;
      case 'End': height = RECENT_MAX_HEIGHT; break;
      case 'ArrowDown': height = measured() + (config.recentBelowProjects ? -28 : 28); break;
      case 'ArrowUp': height = measured() + (config.recentBelowProjects ? 28 : -28); break;
      default: return;
    }
    event.preventDefault();
    updateRecent({ recentHeight: clampRecentHeight(height) });
  });

  return {
    body, section, list, toolbar, handle, order, paint,
    dispose() {
      drag = null;
      handle.remove();
      order.remove();
      body.removeAttribute(BELOW_ATTR);
      section.removeAttribute(RECENT_ATTR);
      section.style.removeProperty(RECENT_HEIGHT_VAR);
    },
  };
}

function syncRecentLayout(scope) {
  const body = modernBody(scope);
  const section = body?.querySelector(`:scope > ${RECENT_SELECTOR}:not(.is-fill)`);
  const list = section?.querySelector(`:scope > ${RECENT_LIST}`);
  const toolbar = section?.querySelector(':scope > [data-sidebar-section="sessions"] .sidebar-toolbar-actions');
  const hasProjects = body?.querySelector(':scope > [data-sidebar-section="projects"] + .sidebar-session-groups');
  if (recentLayout && (!hasProjects || recentLayout.section !== section || recentLayout.list !== list ||
    recentLayout.toolbar !== toolbar || !recentLayout.handle.isConnected || !recentLayout.order.isConnected)) {
    recentLayout.dispose();
    recentLayout = null;
  }
  if (!section || !list || !toolbar || !hasProjects) return;
  recentLayout ??= mountRecentLayout(body, section, list, toolbar);
  recentLayout.paint();
}

function apply(cfg = config) {
  const scope = sidebarScope();
  syncRecentLayout(scope);
  if (!scope) {
    closeMenu();
    return null;
  }
  const rows = applyRows(scope, cfg);
  applyTimeHeaders(scope, cfg);
  ensureButtons(scope, cfg);
  if (menuAnchor && !menuAnchor.isConnected) closeMenu();
  return rows;
}

function scheduleApply() {
  if (scanTimer !== null) return;
  scanTimer = setTimeout(() => {
    scanTimer = null;
    apply();
  }, MUTATION_THROTTLE_MS);
}

// The host's own `pi.ui.injectStyle` wraps every rule in
// `@scope ([data-pi-plugin="<id>"])`, which confines it to the plugin's own
// subtree — useless for touching the host's sidebar. The renderer module shares
// the host document, so it mounts a plain style element instead and removes it
// again on unload.
function mountStyle(css) {
  const element = document.createElement('style');
  element.setAttribute(STYLE_ATTR, 'true');
  element.textContent = css;
  document.head.append(element);
  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    element.remove();
  };
}

// ---------------------------------------------------------------- filter menu

function closeMenu() {
  if (!menuElement) {
    menuProjectKey = null;
    return;
  }
  menuElement.remove();
  menuElement = null;
  menuProjectKey = null;
  if (menuAnchor) menuAnchor.setAttribute('aria-expanded', 'false');
  menuAnchor = null;
}

function positionMenu(anchor) {
  if (!menuElement) return;
  const rect = anchor.getBoundingClientRect();
  const width = menuElement.offsetWidth || 200;
  const height = menuElement.offsetHeight || 260;
  const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
  const top =
    rect.bottom + 6 + height > window.innerHeight - 8
      ? Math.max(8, rect.top - height - 6)
      : rect.bottom + 6;
  menuElement.style.left = `${Math.round(left)}px`;
  menuElement.style.top = `${Math.round(top)}px`;
}

function checkedSummary(filters) {
  const keys = parseFilters(filters);
  if (keys.size === 0) return '全部显示';
  const labels = [];
  for (const group of MENU_GROUPS) {
    for (const item of group) {
      if (item.key && keys.has(item.key)) labels.push(item.label);
    }
  }
  return labels.join('、');
}

function persistConfig(args) {
  const source = host;
  if (!source) return;
  configRevision += 1;
  pendingWrites += 1;
  writeQueue = writeQueue.then(() => source.dispatch('plugin.call', { method: 'setConfig', args }))
    .catch((error) => console.warn('[pi-session-filter] Could not save settings', error))
    .finally(() => { pendingWrites -= 1; });
}

function setProjectFilters(next) {
  config = { ...config, projectFilters: next };
  apply();
  refreshMenu();
  persistConfig({ projectFilters: stringifyProjectFilters(next) });
}

function updateRecent(patch) {
  config = { ...config, ...patch };
  syncRecentLayout(sidebarScope(), config);
  persistConfig(patch);
}

// Ticking a box writes to the project the open menu belongs to, and to nothing
// else.
function toggleFilterOption(optionKey) {
  if (!menuProjectKey) return;
  const selection = projectSelection(config, menuAnchor?.closest(GROUP_SELECTOR));
  const keys = parseFilters(selection.filters);
  if (optionKey === '') {
    keys.clear();
  } else if (keys.has(optionKey)) {
    keys.delete(optionKey);
  } else {
    keys.add(optionKey);
  }
  const next = { ...config.projectFilters, [menuProjectKey]: [...keys].join(',') };
  if (selection.legacyKey) delete next[selection.legacyKey];
  setProjectFilters(next);
}

function runMenuAction(action) {
  if (!menuProjectKey) return;
  if (action === 'all') {
    // Hand this project's set to every project, and drop the per-project sets so
    // nothing keeps an older one.
    config = { ...config, filters: projectSelection(config, menuAnchor?.closest(GROUP_SELECTOR)).filters, projectFilters: {} };
    apply();
    refreshMenu();
    persistConfig({ filters: config.filters, projectFilters: '{}' });
    return;
  }
  if (action === 'default') {
    const next = { ...config.projectFilters };
    delete next[menuProjectKey];
    const legacyKey = projectSelection(config, menuAnchor?.closest(GROUP_SELECTOR)).legacyKey;
    if (legacyKey) delete next[legacyKey];
    setProjectFilters(next);
  }
}

function buildMenu(anchor, cfg) {
  const section = anchor.closest(GROUP_SELECTOR);
  const { filters, selected } = projectSelection(cfg, section);
  const checked = parseFilters(filters);
  const hasTime = projectHasTimeBuckets(section);
  const inherited = !selected;
  const name = groupLabel(section);

  const menu = document.createElement('div');
  menu.className = `sidebar-popover sidebar-sort-menu sidebar-floating-menu ${MENU_CLASS}`;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', MENU_TITLE);

  const title = document.createElement('div');
  title.className = 'sidebar-popover-title';
  title.textContent = `${MENU_TITLE}${name ? ` · ${name}` : ''}${inherited ? '（跟随默认）' : ''}`;
  menu.append(title);

  MENU_GROUPS.forEach((group, index) => {
    if (index > 0) {
      const divider = document.createElement('div');
      divider.className = 'sidebar-popover-divider';
      menu.append(divider);
    }
    if (!hasTime && group.some(({ key }) => TIME_KEYS.has(key))) {
      const note = document.createElement('div');
      note.className = 'pi-filter-time-note';
      note.textContent = '当前侧栏没有时间分组';
      menu.append(note);
    }
    for (const item of group) {
      const selected = item.key === '' ? checked.size === 0 : checked.has(item.key);
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitemcheckbox');
      button.setAttribute('aria-checked', selected ? 'true' : 'false');
      button.disabled = !hasTime && TIME_KEYS.has(item.key);
      button.setAttribute(MENU_KEY_ATTR, item.key);
      if (selected) button.className = 'selected';

      const label = document.createElement('span');
      label.textContent = item.label;
      button.append(label);

      if (selected) {
        const check = document.createElement('span');
        check.className = 'sidebar-sort-check';
        check.textContent = '✓';
        button.append(check);
      }

      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        toggleFilterOption(item.key);
      });
      menu.append(button);
    }
  });

  const divider = document.createElement('div');
  divider.className = 'sidebar-popover-divider';
  menu.append(divider);
  for (const item of MENU_ACTIONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.setAttribute(MENU_ACTION_ATTR, item.action);
    button.append(document.createTextNode(item.label));
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      runMenuAction(item.action);
    });
    menu.append(button);
  }

  menu.addEventListener('pointerdown', (event) => event.stopPropagation());
  return menu;
}

// Ticking a box keeps the menu open, so the check marks have to be redrawn.
function refreshMenu() {
  if (!menuElement || !menuAnchor) return;
  const anchor = menuAnchor;
  const next = buildMenu(anchor, config);
  menuElement.replaceWith(next);
  menuElement = next;
  positionMenu(anchor);
}

function openMenu(anchor) {
  closeMenu();
  menuAnchor = anchor;
  menuProjectKey = projectKeyOf(anchor.closest(GROUP_SELECTOR));
  anchor.setAttribute('aria-expanded', 'true');
  menuElement = buildMenu(anchor, config);
  document.body.append(menuElement);
  positionMenu(anchor);
}

function onDocumentPointerDown(event) {
  if (!menuElement) return;
  if (menuElement.contains(event.target) || (menuAnchor && menuAnchor.contains(event.target))) return;
  closeMenu();
}

function onDocumentKeyDown(event) {
  if (event.key === 'Escape') closeMenu();
}

function ensureButtons(scope, cfg) {
  for (const header of scope.querySelectorAll(PROJECT_HEADER_SELECTOR)) {
    const section = header.closest(GROUP_SELECTOR);
    const projectKey = projectKeyOf(section);
    const existing = header.querySelector(`.${BUTTON_CLASS}`);
    // Real projects can be configured while empty; the unkeyed placeholder cannot.
    const title = header.querySelector(PROJECT_TITLE_SELECTOR);
    if (!projectKey || !title || (!section.hasAttribute(PROJECT_KEY_ATTR) && !section.querySelector(ROW_SELECTOR))) {
      if (existing) existing.remove();
      continue;
    }

    const filters = usableFilters(projectSelection(cfg, section).filters, projectHasTimeBuckets(section));
    const active = parseFilters(filters).size > 0;
    const name = groupLabel(section);
    const label = `${MENU_TITLE}${name ? `（${name}）` : ''}：${checkedSummary(filters)}`;
    if (existing) {
      existing.setAttribute('data-pi-filter-active', active ? 'true' : 'false');
      existing.title = label;
      continue;
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = BUTTON_CLASS;
    button.setAttribute('data-pi-filter-active', active ? 'true' : 'false');
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.title = label;
    button.setAttribute('aria-label', MENU_TITLE);
    button.innerHTML = FUNNEL_ICON;
    button.addEventListener('pointerdown', (event) => event.stopPropagation());
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (menuAnchor === button) {
        closeMenu();
        return;
      }
      openMenu(button);
    });
    // The host's header handler ignores clicks that land on a button, so this
    // cannot switch projects.
    title.after(button);
  }
}

// ------------------------------------------------------------------- lifecycle

async function fetchConfig() {
  if (!host) return null;
  try {
    const answer = await host.dispatch('plugin.call', { method: 'getConfig', args: {} });
    if (!answer || typeof answer !== 'object') return null;
    return normalizeConfig(answer);
  } catch (error) {
    // A refused or unanswered call keeps the last known configuration.
    return null;
  }
}

async function syncConfig() {
  if (pendingWrites) return;
  const source = host;
  const revision = ++configRevision;
  const next = await fetchConfig();
  if (host !== source || configRevision !== revision || pendingWrites || !next || sameConfig(next, config)) return;
  config = next;
  apply();
  refreshMenu();
}

function handleVisibility() {
  if (document.hidden) return;
  void syncConfig();
}

function handleViewportChange(event) {
  // Scrolling only repositions the menu; sizing follows viewport changes.
  if (event.type === 'resize') recentLayout?.paint();
  if (menuElement && menuAnchor) positionMenu(menuAnchor);
}

export async function onLoad(pi) {
  host = pi;
  disposers.push(mountStyle(STYLE));

  const initial = await fetchConfig();
  if (host !== pi) return;
  config = normalizeConfig(initial);
  apply();

  if (typeof MutationObserver === 'function' && document.documentElement) {
    observer = new MutationObserver(scheduleApply);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  document.addEventListener('visibilitychange', handleVisibility);
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  document.addEventListener('keydown', onDocumentKeyDown, true);
  window.addEventListener('resize', handleViewportChange);
  window.addEventListener('scroll', handleViewportChange, true);

  pollTimer = setInterval(() => {
    void syncConfig();
  }, CONFIG_POLL_MS);
}

export async function onUnload() {
  closeMenu();
  recentLayout?.dispose();
  recentLayout = null;
  configRevision += 1;
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (scanTimer !== null) {
    clearTimeout(scanTimer);
    scanTimer = null;
  }
  document.removeEventListener('visibilitychange', handleVisibility);
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  document.removeEventListener('keydown', onDocumentKeyDown, true);
  window.removeEventListener('resize', handleViewportChange);
  window.removeEventListener('scroll', handleViewportChange, true);

  for (const element of document.querySelectorAll(`[${ATTR}]`)) element.removeAttribute(ATTR);
  for (const element of document.querySelectorAll(`.${BUTTON_CLASS}`)) element.remove();

  for (const dispose of disposers.splice(0)) {
    try {
      dispose();
    } catch (error) {
      // Nothing useful to do while unloading.
    }
  }

  host = null;
}

export const __internals = {
  normalizeConfig,
  parsePrefixes,
  parseFilters,
  bucketOf,
  checkedSummary,
  DEFAULT_CONFIG,
  MENU_GROUPS,
  MENU_ACTIONS,
  groupLabel,
  projectKeyOf,
};
