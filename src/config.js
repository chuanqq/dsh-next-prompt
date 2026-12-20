export const DEFAULTS = Object.freeze({
  enabled: true,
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

export const LIMITS = Object.freeze({
  contextBudget: [256, 8192],
  maxOutputTokens: [16, 2048],
  maxChars: [16, 180],
  delayMs: [0, 5000],
  timeoutMs: [1000, 60000],
})

export const API_PATH = '/api/chuanqq-dsh-next-prompt'
