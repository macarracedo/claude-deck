/**
 * SVG Icon Renderer for Ulanzi D200X keys
 *
 * Generates dynamic SVG icons for each key type:
 * - Agent Status: color-coded status indicator
 * - Token Counter: usage bar with percentage
 * - Session Info: active session count
 * - Quick Action: action button icon
 *
 * Standard key: 72×72 canvas (sent as base64 PNG via Canvas)
 * Wide key: 458×196
 */

// Color palette
const COLORS = {
  bg: '#1a1a2e',
  bgLight: '#16213e',
  primary: '#e94560',    // Claude red
  secondary: '#0f3460',
  accent: '#533483',
  text: '#ffffff',
  textDim: '#a0a0b0',
  success: '#00d26a',
  warning: '#ffc107',
  error: '#ff4444',
  info: '#4fc3f7'
};

/**
 * Generate Agent Status icon
 */
export function renderAgentStatus({ status = 'idle', model = '', sessionId = '' } = {}) {
  const statusColor = {
    active: COLORS.success,
    idle: COLORS.textDim,
    error: COLORS.error,
    working: COLORS.warning
  }[status] || COLORS.textDim;

  const statusLabel = {
    active: 'ACTIVE',
    idle: 'IDLE',
    error: 'ERROR',
    working: 'WORK'
  }[status] || 'IDLE';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72">
  <rect width="72" height="72" rx="8" fill="${COLORS.bg}"/>
  <!-- Status dot -->
  <circle cx="36" cy="22" r="8" fill="${statusColor}" opacity="0.9"/>
  <circle cx="36" cy="22" r="4" fill="${statusColor}">
    ${status === 'working' ? '<animate attributeName="r" values="4;6;4" dur="1.5s" repeatCount="indefinite"/>' : ''}
  </circle>
  <!-- Status text -->
  <text x="36" y="44" text-anchor="middle" font-family="Arial,sans-serif" font-size="9" font-weight="bold" fill="${COLORS.text}">${statusLabel}</text>
  <!-- Model -->
  <text x="36" y="58" text-anchor="middle" font-family="Arial,sans-serif" font-size="7" fill="${COLORS.textDim}">${(model || 'Claude').substring(0, 10)}</text>
</svg>`;
}

/**
 * Generate Token Counter icon
 */
export function renderTokenCounter({ used = 0, limit = 0, percentUsed = 0, plan = '' } = {}) {
  const pct = Math.min(percentUsed, 100);
  const barWidth = 48;
  const filled = (barWidth * pct) / 100;

  const barColor = pct > 90 ? COLORS.error :
                   pct > 70 ? COLORS.warning :
                   COLORS.success;

  const displayUsed = used > 999 ? `${(used / 1000).toFixed(1)}k` : String(used);
  const displayLimit = limit > 999 ? `${(limit / 1000).toFixed(1)}k` : String(limit);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72">
  <rect width="72" height="72" rx="8" fill="${COLORS.bg}"/>
  <!-- Percentage -->
  <text x="36" y="22" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" font-weight="bold" fill="${barColor}">${Math.round(pct)}%</text>
  <!-- Progress bar background -->
  <rect x="12" y="30" width="${barWidth}" height="8" rx="4" fill="${COLORS.secondary}"/>
  <!-- Progress bar fill -->
  <rect x="12" y="30" width="${Math.max(filled, 1)}" height="8" rx="4" fill="${barColor}"/>
  <!-- Usage text -->
  <text x="36" y="52" text-anchor="middle" font-family="Arial,sans-serif" font-size="8" fill="${COLORS.text}">${displayUsed}/${displayLimit}</text>
  <!-- Plan -->
  <text x="36" y="64" text-anchor="middle" font-family="Arial,sans-serif" font-size="7" fill="${COLORS.textDim}">${(plan || 'tokens').substring(0, 12)}</text>
</svg>`;
}

/**
 * Generate Session Info icon
 */
export function renderSessionInfo({ totalSessions = 0, activeSessions = 0, sources = [] } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72">
  <rect width="72" height="72" rx="8" fill="${COLORS.bg}"/>
  <!-- Active count -->
  <text x="36" y="28" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" font-weight="bold" fill="${activeSessions > 0 ? COLORS.success : COLORS.textDim}">${activeSessions}</text>
  <!-- Label -->
  <text x="36" y="42" text-anchor="middle" font-family="Arial,sans-serif" font-size="8" fill="${COLORS.text}">ACTIVE</text>
  <!-- Total -->
  <text x="36" y="56" text-anchor="middle" font-family="Arial,sans-serif" font-size="8" fill="${COLORS.textDim}">${totalSessions} total</text>
  <!-- Sources -->
  <text x="36" y="66" text-anchor="middle" font-family="Arial,sans-serif" font-size="6" fill="${COLORS.accent}">${sources.join(' · ').substring(0, 16)}</text>
</svg>`;
}

/**
 * Generate Quick Action icon
 */
export function renderQuickAction({ actionType = 'refresh', label = '' } = {}) {
  const icons = {
    refresh: `<path d="M36 16 A16 16 0 1 1 20 32" stroke="${COLORS.primary}" fill="none" stroke-width="3" stroke-linecap="round"/>
              <polygon points="22,24 18,32 26,32" fill="${COLORS.primary}"/>`,
    newchat: `<rect x="22" y="20" width="28" height="28" rx="4" fill="none" stroke="${COLORS.info}" stroke-width="2"/>
              <line x1="36" y1="28" x2="36" y2="40" stroke="${COLORS.info}" stroke-width="2"/>
              <line x1="30" y1="34" x2="42" y2="34" stroke="${COLORS.info}" stroke-width="2"/>`,
    settings: `<circle cx="36" cy="36" r="10" fill="none" stroke="${COLORS.textDim}" stroke-width="2"/>
               <circle cx="36" cy="36" r="4" fill="${COLORS.textDim}"/>
               <line x1="36" y1="20" x2="36" y2="26" stroke="${COLORS.textDim}" stroke-width="2"/>
               <line x1="36" y1="46" x2="36" y2="52" stroke="${COLORS.textDim}" stroke-width="2"/>`
  };

  const displayLabel = label || actionType.toUpperCase();

  return `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72">
  <rect width="72" height="72" rx="8" fill="${COLORS.bg}"/>
  ${icons[actionType] || icons.refresh}
  <text x="36" y="62" text-anchor="middle" font-family="Arial,sans-serif" font-size="7" fill="${COLORS.textDim}">${displayLabel.substring(0, 10)}</text>
</svg>`;
}

/**
 * Generate wide key dashboard (458×196)
 */
export function renderWideDashboard({ used = 0, limit = 0, percentUsed = 0, plan = '', activeSessions = 0, status = 'idle' } = {}) {
  const pct = Math.min(percentUsed, 100);
  const barWidth = 300;
  const filled = (barWidth * pct) / 100;
  const barColor = pct > 90 ? COLORS.error : pct > 70 ? COLORS.warning : COLORS.success;
  const statusColor = status === 'active' ? COLORS.success : status === 'error' ? COLORS.error : COLORS.textDim;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="458" height="196" viewBox="0 0 458 196">
  <rect width="458" height="196" rx="12" fill="${COLORS.bg}"/>
  <!-- Title -->
  <text x="24" y="36" font-family="Arial,sans-serif" font-size="18" font-weight="bold" fill="${COLORS.primary}">Claude Deck</text>
  <circle cx="430" cy="28" r="6" fill="${statusColor}"/>
  <!-- Usage bar -->
  <text x="24" y="68" font-family="Arial,sans-serif" font-size="12" fill="${COLORS.textDim}">Usage</text>
  <text x="434" y="68" text-anchor="end" font-family="Arial,sans-serif" font-size="14" font-weight="bold" fill="${barColor}">${Math.round(pct)}%</text>
  <rect x="24" y="78" width="${barWidth}" height="12" rx="6" fill="${COLORS.secondary}"/>
  <rect x="24" y="78" width="${Math.max(filled, 2)}" height="12" rx="6" fill="${barColor}"/>
  <text x="334" y="88" font-family="Arial,sans-serif" font-size="10" fill="${COLORS.textDim}">${used}/${limit}</text>
  <!-- Stats -->
  <text x="24" y="124" font-family="Arial,sans-serif" font-size="11" fill="${COLORS.textDim}">Plan: <tspan fill="${COLORS.text}">${plan || '—'}</tspan></text>
  <text x="24" y="146" font-family="Arial,sans-serif" font-size="11" fill="${COLORS.textDim}">Sessions: <tspan fill="${COLORS.text}">${activeSessions}</tspan></text>
  <!-- Footer -->
  <text x="24" y="180" font-family="Arial,sans-serif" font-size="9" fill="${COLORS.accent}">github.com/manucouto1/claude-deck</text>
</svg>`;
}

export default {
  renderAgentStatus,
  renderTokenCounter,
  renderSessionInfo,
  renderQuickAction,
  renderWideDashboard,
  COLORS
};
