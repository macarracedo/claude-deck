/**
 * Pure SVG renderers: (data, options) -> SVG string. No I/O and no plugin state.
 * Standard keys are 144x144, the D200X wide key is 458x196.
 */

export const C = {
  bg:      '#121424',
  card:    '#1a1d33',
  track:   '#2a2f4f',
  claude:  '#e94560',
  claude7: '#f9a8b8',
  agy:     '#4fc3f7',
  extra:   '#a78bfa',
  text:    '#ffffff',
  dim:     '#949bb8',
  muted:   '#5e6585',
  ok:      '#22c55e',
  warn:    '#f59e0b',
  err:     '#ef4444',
  offline: '#64748b'
};

const TAG = { claude: 'CLD', antigravity: 'AGY' };
const ACCENT = { claude: C.claude, antigravity: C.agy };

// ─── Helpers ─────────────────────────────────────────────────────
const clamp = (n) => Math.min(100, Math.max(0, Number(n) || 0));

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function fmtReset(iso, now = Date.now()) {
  if (!iso) return '—';
  const diff = new Date(iso).getTime() - now;
  if (diff <= 0) return 'now';
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h${mins % 60 ? (mins % 60) + 'm' : ''}`;
  const days = Math.floor(hrs / 24);
  return `${days}d${hrs % 24 ? (hrs % 24) + 'h' : ''}`;
}

/** Severity always follows quota used, whichever metric is displayed. */
const severityColor = (used) => (used >= 90 ? C.err : used >= 75 ? C.warn : C.ok);

function text(x, y, str, { size = 11, fill = C.dim, anchor = 'start', bold = false } = {}) {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="Arial,sans-serif" font-size="${size}"${bold ? ' font-weight="bold"' : ''} fill="${fill}">${esc(str)}</text>`;
}

function svg(body, { w = 144, h = 144, dots } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<rect width="${w}" height="${h}" rx="16" fill="${C.bg}"/>
${body}
${renderDots(dots, w, h)}
</svg>`;
}

/** Pagination dots for cycling buttons: { index, count }. */
function renderDots(dots, w, h) {
  if (!dots || dots.count < 2) return '';
  const gap = 9;
  const x0 = w / 2 - ((dots.count - 1) * gap) / 2;
  return Array.from({ length: dots.count }, (_, i) =>
    `<circle cx="${x0 + i * gap}" cy="${h - 5}" r="2.2" fill="${i === dots.index ? C.text : C.muted}"/>`
  ).join('');
}

function bar(x, y, w, h, q, metric) {
  const shown = shownPct(q, metric);
  const fill = shown > 0 ? `<rect x="${x}" y="${y}" width="${Math.max(h, (w * shown) / 100).toFixed(1)}" height="${h}" rx="${h / 2}" fill="${quotaColor(q)}"/>` : '';
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${C.track}"/>${fill}`;
}

function ring(cx, cy, r, stroke, q, metric, color) {
  const len = 2 * Math.PI * r;
  const shown = shownPct(q, metric);
  // Round caps add half a stroke at each end; compensate so 96% doesn't look like a closed ring.
  const dash = shown >= 100 ? len : Math.max(0.1, (len * shown) / 100 - stroke);
  const start = shown >= 100 ? -90 : -90 + (stroke / 2 / len) * 360;
  const arc = shown > 0
    ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} ${(len + stroke).toFixed(1)}" transform="rotate(${start.toFixed(1)} ${cx} ${cy})"/>`
    : '';
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${C.track}" stroke-width="${stroke}"/>${arc}`;
}

// ─── Quota view model ────────────────────────────────────────────
/** A quota is { label, used (0-100 or null when unavailable), resetsAt, color }. */
function quota(provider, win) {
  const src = provider?.status === 'connected' ? provider[win] : null;
  return {
    label: win === 'session' ? '5h' : '7d',
    used: typeof src?.percentUsed === 'number' ? clamp(src.percentUsed) : null,
    resetsAt: src?.resetsAt || null,
    color: provider?.id === 'antigravity' ? C.agy : win === 'session' ? C.claude : C.claude7
  };
}

function extraQuota(provider) {
  const e = provider?.status === 'connected' ? provider.extraUsage : null;
  if (!e?.enabled || !(e.limit > 0)) return null;
  return { label: '+', used: clamp((e.used / e.limit) * 100), resetsAt: null, color: C.extra };
}

const shownPct = (q, metric) => (q.used === null ? 0 : metric === 'left' ? 100 - q.used : q.used);
const quotaColor = (q) => (q.used === null ? C.muted : severityColor(q.used));
const pctText = (q, metric) => (q.used === null ? '—' : `${Math.round(shownPct(q, metric))}%`);

/** The window to feature for a provider, and the other one if it has data. */
function pickQuotas(provider, win, preferWorst = false) {
  const session = quota(provider, 'session');
  const weekly = quota(provider, 'weekly');
  if (session.used === null) {
    return [weekly.used === null && provider?.id !== 'antigravity' && win !== 'weekly' ? session : weekly, null];
  }
  const weeklyFirst = win === 'weekly' || (win === 'auto' && preferWorst && weekly.used > session.used);
  return weeklyFirst ? [weekly, session] : [session, weekly.used === null ? null : weekly];
}

const findProvider = (data, id) => data?.providers?.find((p) => p.id === id) || null;

function mostUrgentProvider(data) {
  const worst = (p) => p.mostUrgent?.percent ?? -1;
  return (data?.providers || [])
    .filter((p) => p.status === 'connected')
    .sort((a, b) => worst(b) - worst(a))[0] || findProvider(data, 'claude');
}

// ─── Quota buttons ───────────────────────────────────────────────
/**
 * @param data    GET /api/providers response
 * @param target  'all' | 'claude' | 'antigravity' | 'urgent'
 * @param opts    { viz, window, metric, dots }
 */
export function renderQuota(data, target, { viz = 'bar', window = 'auto', metric = 'used', dots } = {}) {
  const claude = findProvider(data, 'claude');
  const agy = findProvider(data, 'antigravity');

  if (target === 'all') {
    const pair = [
      { tag: TAG.claude, accent: C.claude, quotas: pickQuotas(claude, 'session') },
      { tag: TAG.antigravity, accent: C.agy, quotas: pickQuotas(agy, 'weekly') }
    ];
    if (viz === 'wide') return renderWide(data, [claude, agy], metric, dots);
    if (viz === 'rings') {
      return renderRings([
        { ...quota(claude, 'session'), label: '5h' },
        { ...quota(claude, 'weekly'), label: '7d' },
        { ...quota(agy, 'weekly'), label: 'AG' }
      ], metric, dots);
    }
    if (viz === 'ring') return renderTwinRings(pair, metric, dots);
    if (viz === 'numeric') return renderDualNumeric(pair, metric, dots);
    return renderDualBars(pair, metric, dots);
  }

  const provider = target === 'urgent' ? mostUrgentProvider(data) : findProvider(data, target);
  const id = provider?.id || target;
  const [main, other] = pickQuotas(provider, window, target === 'urgent');
  const view = { tag: TAG[id] || 'CLD', accent: ACCENT[id] || C.claude, main, other, provider };

  if (viz === 'wide') return renderWide(data, [provider], metric, dots);
  if (viz === 'rings') {
    const session = quota(provider, 'session');
    const rings = [session.used === null && id === 'antigravity' ? null : session, quota(provider, 'weekly'), extraQuota(provider)];
    return renderRings(rings.filter(Boolean), metric, dots);
  }
  if (viz === 'ring') return renderSingleRing(view, metric, dots);
  if (viz === 'numeric') return renderNumeric(view, metric, dots);
  return renderSingleBar(view, metric, dots);
}

function footer(provider) {
  const e = provider?.extraUsage;
  if (e?.enabled && e.limit > 0) return { str: `+${e.used.toFixed(0)}/${e.limit.toFixed(0)} ${e.currency}`, fill: C.extra };
  return { str: `${provider?.sessions?.active || 0} active`, fill: C.muted };
}

const secondary = (main, other, metric) =>
  other ? `${other.label} ${pctText(other, metric)} · ${fmtReset(main.resetsAt)}` : `resets ${fmtReset(main.resetsAt)}`;

function renderSingleBar({ tag, accent, main, other, provider }, metric, dots) {
  const foot = footer(provider);
  return svg([
    `<rect x="16" y="0" width="112" height="4" rx="2" fill="${accent}"/>`,
    text(16, 26, tag, { size: 13, bold: true, fill: accent }),
    text(128, 26, `${main.label} ${metric.toUpperCase()}`, { anchor: 'end' }),
    text(72, 68, pctText(main, metric), { size: 38, bold: true, anchor: 'middle', fill: quotaColor(main) }),
    bar(16, 80, 112, 12, main, metric),
    text(72, 111, secondary(main, other, metric), { size: 12, anchor: 'middle' }),
    text(72, 128, foot.str, { size: 11, anchor: 'middle', fill: foot.fill })
  ].join('\n'), { dots });
}

function renderSingleRing({ tag, accent, main, other }, metric, dots) {
  return svg([
    ring(72, 60, 46, 11, main, metric, quotaColor(main)),
    text(72, 45, tag, { size: 12, bold: true, anchor: 'middle', fill: accent }),
    text(72, 70, pctText(main, metric), { size: 25, bold: true, anchor: 'middle', fill: C.text }),
    text(72, 85, `${main.label} ${metric}`, { size: 11, anchor: 'middle' }),
    text(72, 130, secondary(main, other, metric), { size: 12, anchor: 'middle' })
  ].join('\n'), { dots });
}

function renderNumeric({ tag, accent, main }, metric, dots) {
  return svg([
    text(72, 30, `${tag} ${main.label}`, { size: 15, bold: true, anchor: 'middle', fill: accent }),
    text(72, 87, pctText(main, metric), { size: 52, bold: true, anchor: 'middle', fill: quotaColor(main) }),
    text(72, 107, metric, { size: 13, anchor: 'middle' }),
    text(72, 128, `↻ ${fmtReset(main.resetsAt)}`, { size: 13, anchor: 'middle' })
  ].join('\n'), { dots });
}

function renderDualBars(pair, metric, dots) {
  const row = ({ tag, accent, quotas: [main, other] }, y) => [
    `<circle cx="20" cy="${y - 4}" r="4.5" fill="${accent}"/>`,
    text(30, y, tag, { size: 13, bold: true, fill: C.text }),
    text(128, y, pctText(main, metric), { size: 16, bold: true, anchor: 'end', fill: quotaColor(main) }),
    bar(16, y + 8, 112, 10, main, metric),
    text(16, y + 32, `${main.label} ${fmtReset(main.resetsAt)}`),
    text(128, y + 32, other ? `${other.label} ${pctText(other, metric)}` : metric, { anchor: 'end' })
  ].join('\n');
  return svg([
    row(pair[0], 26),
    `<line x1="16" y1="70" x2="128" y2="70" stroke="${C.track}"/>`,
    row(pair[1], 94)
  ].join('\n'), { dots });
}

function renderTwinRings(pair, metric, dots) {
  const col = ({ tag, accent, quotas: [main] }, cx) => [
    text(cx, 28, tag, { size: 13, bold: true, anchor: 'middle', fill: accent }),
    ring(cx, 69, 26, 8, main, metric, quotaColor(main)),
    text(cx, 74, pctText(main, metric), { size: 14, bold: true, anchor: 'middle', fill: C.text }),
    text(cx, 114, `${main.label} ${metric}`, { anchor: 'middle' }),
    text(cx, 129, fmtReset(main.resetsAt), { anchor: 'middle' })
  ].join('\n');
  return svg(`${col(pair[0], 38)}\n${col(pair[1], 106)}`, { dots });
}

function renderDualNumeric(pair, metric, dots) {
  const row = ({ tag, accent, quotas: [main] }, y) => [
    text(16, y - 14, tag, { size: 14, bold: true, fill: accent }),
    text(16, y + 1, `${main.label} ${metric}`),
    text(130, y, pctText(main, metric), { size: 32, bold: true, anchor: 'end', fill: quotaColor(main) })
  ].join('\n');
  return svg([
    row(pair[0], 52),
    `<line x1="16" y1="72" x2="128" y2="72" stroke="${C.track}"/>`,
    row(pair[1], 113)
  ].join('\n'), { dots });
}

/** Concentric rings, outermost first. Colour identifies the quota; its legend value turns amber/red near the limit. */
function renderRings(quotas, metric, dots) {
  const radii = [46, 34, 22];
  const cols = { 1: [72], 2: [42, 102], 3: [26, 72, 118] }[quotas.length];
  return svg(quotas.map((q, i) => [
    ring(72, 54, radii[i], 9, q, metric, q.color),
    text(cols[i], 117, q.label, { size: 10, bold: true, anchor: 'middle', fill: q.color }),
    text(cols[i], 131, pctText(q, metric), { size: 13, bold: true, anchor: 'middle', fill: q.used >= 75 ? severityColor(q.used) : C.text })
  ].join('\n')).join('\n'), { dots });
}

function renderWide(data, providers, metric, dots) {
  const rows = providers.filter(Boolean).flatMap((p) => {
    const name = p.id === 'antigravity' ? 'AGY' : p.name;
    const extra = extraQuota(p);
    return [
      p.id === 'antigravity' && !p.session ? null : { ...quota(p, 'session'), name: `${name} 5h` },
      { ...quota(p, 'weekly'), name: `${name} 7d` },
      extra && providers.length === 1 ? { ...extra, name: `${name} extra`, note: `${p.extraUsage.used.toFixed(2)} ${p.extraUsage.currency}` } : null
    ].filter(Boolean);
  });
  const summary = data?.summary || {};
  const extra = providers.length > 1 && providers.find((p) => extraQuota(p))?.extraUsage;
  const step = rows.length > 2 ? 37 : 46;
  const y0 = rows.length > 2 ? 68 : 76;

  return svg([
    text(20, 32, `AI quota ${metric}`, { size: 17, bold: true, fill: C.text }),
    text(438, 32, `${summary.activeSessions || 0} active · ${summary.connectedCount || 0}/${summary.totalCount || 0} online`, { size: 13, anchor: 'end' }),
    ...rows.map((q, i) => {
      const y = y0 + i * step;
      return [
        `<circle cx="26" cy="${y - 5}" r="5" fill="${q.color}"/>`,
        text(39, y, q.name, { size: 14, bold: true, fill: C.text }),
        bar(140, y - 12, 180, 14, q, metric),
        text(372, y, pctText(q, metric), { size: 16, bold: true, anchor: 'end', fill: quotaColor(q) }),
        text(438, y, q.note || fmtReset(q.resetsAt), { size: 12, anchor: 'end' })
      ].join('\n');
    }),
    extra ? text(20, 178, `Claude extra: ${extra.used.toFixed(2)} / ${extra.limit.toFixed(2)} ${extra.currency}`, { size: 12, fill: C.extra }) : ''
  ].join('\n'), { w: 458, h: 196, dots });
}

// ─── Other buttons ───────────────────────────────────────────────
export function renderOffline(title, wide = false) {
  const [w, h] = wide ? [458, 196] : [144, 144];
  const cx = w / 2;
  const dy = (h - 144) / 2;
  return svg([
    `<circle cx="${cx}" cy="${48 + dy}" r="14" fill="${C.offline}" opacity="0.25"/>`,
    `<circle cx="${cx}" cy="${48 + dy}" r="7" fill="${C.offline}"/>`,
    text(cx, 88 + dy, 'OFFLINE', { size: 18, bold: true, anchor: 'middle', fill: C.err }),
    text(cx, 110 + dy, title, { size: 12, anchor: 'middle' }),
    text(cx, 127 + dy, 'Starting bridge…', { size: 11, anchor: 'middle', fill: C.muted })
  ].join('\n'), { w, h });
}

export function renderStatus(data, target = 'all') {
  const shown = (target === 'all' ? ['claude', 'antigravity'] : [target])
    .map((id) => ({ id, p: findProvider(data, id) }));
  const active = shown.reduce((n, { p }) => n + (p?.sessions?.active || 0), 0);
  const total = shown.reduce((n, { p }) => n + (p?.sessions?.total || 0), 0);
  const xs = shown.length === 1 ? [45] : [14, 76];

  return svg([
    text(72, 26, 'AI STATUS', { size: 12, bold: true, anchor: 'middle' }),
    text(72, 68, active, { size: 38, bold: true, anchor: 'middle', fill: active > 0 ? C.ok : C.text }),
    text(72, 87, `ACTIVE / ${total}`, { size: 12, anchor: 'middle' }),
    ...shown.map(({ id, p }, i) => {
      const ok = p?.status === 'connected';
      const x = xs[i];
      return [
        `<rect x="${x}" y="102" width="54" height="24" rx="12" fill="${C.card}" stroke="${ok ? ACCENT[id] : C.track}" stroke-width="1.5"/>`,
        `<circle cx="${x + 12}" cy="114" r="4" fill="${ok ? C.ok : C.err}"/>`,
        text(x + 32, 118, TAG[id], { size: 11, bold: true, anchor: 'middle', fill: C.text })
      ].join('\n');
    })
  ].join('\n'));
}

const QUICK = {
  refresh:  { glyph: '↻', label: 'REFRESH', color: C.claude },
  settings: { glyph: '⚙', label: 'DASHBOARD', color: C.agy },
  cycle:    { glyph: '⇄', label: 'SWITCH', color: C.extra }
};
const QUICK_FEEDBACK = {
  busy:  { glyph: '↻', label: 'SYNCING', color: C.warn },
  ok:    { glyph: '✓', label: 'SYNCED', color: C.ok },
  error: { glyph: '✕', label: 'ERROR', color: C.err }
};

/** @param feedback  undefined | 'busy' | 'ok' | 'error' (transient refresh state) */
export function renderQuick(actionType, label, feedback) {
  const base = QUICK[actionType] || QUICK.refresh;
  const cfg = QUICK_FEEDBACK[feedback] || { ...base, label: label || base.label };
  const size = cfg.label.length > 11 ? 11 : 14;
  const caption = cfg.label.length > 18 ? `${cfg.label.slice(0, 17)}…` : cfg.label;
  return svg([
    text(72, 78, cfg.glyph, { size: 54, bold: true, anchor: 'middle', fill: cfg.color }),
    text(72, 114, caption, { size, bold: true, anchor: 'middle' })
  ].join('\n'));
}
