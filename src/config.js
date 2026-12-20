export const PRESETS = Object.freeze({
  economy: {
    contextBudget: 2048, historyTurns: 2, candidates: 1, maxOutputTokens: 256, maxChars: 240,
    thinking: false, effort: 'low', timeoutMs: 6000, styleSamples: 3, style: 'off',
    memoryBudget: 256, ranking: 'model', filter: 'smart',
  },
  balanced: {
    contextBudget: 8192, historyTurns: 5, candidates: 3, maxOutputTokens: 768, maxChars: 600,
    thinking: true, effort: 'low', timeoutMs: 12000, styleSamples: 10, style: 'normal',
    memoryBudget: 768, ranking: 'smart', filter: 'smart',
  },
  quality: {
    contextBudget: 16384, historyTurns: 10, candidates: 3, maxOutputTokens: 2048, maxChars: 1200,
    thinking: true, effort: 'high', timeoutMs: 25000, styleSamples: 20, style: 'strong',
    memoryBudget: 1600, ranking: 'smart', filter: 'smart',
  },
})

export const PROFILE_KEYS = Object.keys(PRESETS.quality)
export const LENGTH_PREFERENCES = Object.freeze(['detailed', 'auto', 'concise'])
export const DEFAULTS = Object.freeze({
  enabled: true,
  acceptKey: 'Tab',
  provider: '',
  model: '',
  preset: 'quality',
  customProfile: null,
  ...PRESETS.quality,
  lengthPreference: 'detailed',
  guidance: '',
  cycleKeys: 'alt',
  trigger: 'prefetch',
  delayMs: 350,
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
    !['acceptKey', 'cycleKeys', 'preset', 'customProfile'].includes(key) && previous[key] !== next[key])
}

export const LIMITS = Object.freeze({
  contextBudget: [256, 32768],
  historyTurns: [1, 20],
  memoryBudget: [0, 4096],
  styleSamples: [1, 20],
  candidates: [1, 5],
  maxOutputTokens: [16, 8192],
  maxChars: [16, 2000],
  delayMs: [0, 5000],
  timeoutMs: [1000, 60000],
})

export const API_PATH = '/api/chuanqq-dsh-next-prompt'
