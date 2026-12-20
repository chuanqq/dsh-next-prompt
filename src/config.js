export const DEFAULTS = Object.freeze({
  enabled: true,
  acceptKey: 'Tab',
  provider: '',
  model: '',
  thinking: false,
  effort: 'low',
  contextBudget: 800,
  maxOutputTokens: 64,
  maxChars: 48,
  trigger: 'prefetch',
  delayMs: 350,
  timeoutMs: 8000,
})

// Keep the setting, keyboard matcher and hint in sync.
export const ACCEPT_KEYS = Object.freeze(['Tab', 'ArrowRight', 'Alt+ArrowRight', 'none'])

export function acceptKeyLabel(key) {
  if (key === 'ArrowRight') return '→'
  if (key === 'Alt+ArrowRight') return 'Alt + →'
  return key === 'none' ? '' : 'Tab'
}

export function predictionSettingsChanged(previous, next) {
  return !previous || !next || Object.keys(DEFAULTS).some(key =>
    key !== 'acceptKey' && previous[key] !== next[key])
}

export const LIMITS = Object.freeze({
  contextBudget: [256, 8192],
  maxOutputTokens: [16, 2048],
  maxChars: [16, 180],
  delayMs: [0, 5000],
  timeoutMs: [1000, 60000],
})

export const API_PATH = '/api/chuanqq-dsh-next-prompt'
