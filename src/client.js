import { API_PATH, predictionSettingsChanged } from './config.js'
import { registerComposer } from './composer.jsx'
import { registerSettings } from './settings.jsx'

export const inject = ['slots', 'sessions', 'locale', 'conversation']

async function post(payload, signal, onStart) {
  const response = await fetch(API_PATH.slice(1), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  })
  if (!response.ok) throw new Error('chuanqq-dsh-next-prompt: HTTP ' + response.status)
  if (!signal.aborted && response.headers.get('x-chuanqq-dsh-next-prompt') === 'generating') onStart?.()
  return response.json()
}

export function apply(ctx) {
  const listeners = new Set()
  let settings = null
  let revision = 0
  const update = value => {
    if (settings && value && Object.keys(value).every(key => value[key] === settings[key])) return
    const reset = predictionSettingsChanged(settings, value)
    settings = value
    for (const listener of listeners) listener(reset)
  }
  const lifecycle = new AbortController()
  const read = async () => {
    const current = ++revision
    try {
      const value = await post({ op: 'read' }, lifecycle.signal)
      if (current === revision) update(value)
    } catch {
      // Never make a prediction when the host configuration is unknown.
      if (current === revision && !lifecycle.signal.aborted) update(null)
    }
  }
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('chuanqq-dsh-next-prompt') : null
  const api = {
    getSettings: () => settings,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    subscribePrediction(listener) {
      return api.subscribe(reset => { if (reset) listener() })
    },
    async load() {
      const current = ++revision
      const result = await post({ op: 'load' }, lifecycle.signal)
      if (current === revision) update(result.settings)
      return result
    },
    async save(next) {
      const value = await post({ op: 'save', settings: next }, lifecycle.signal)
      revision++
      update(value)
      channel?.postMessage('refresh')
      return value
    },
    predict(sessionId, signal, turn, { recover, onStart }) {
      const deadline = AbortSignal.timeout(settings.timeoutMs + 2500)
      return post({ op: 'predict', sessionId, turn, recover },
        AbortSignal.any([signal, deadline, lifecycle.signal]), onStart)
    },
  }
  ctx.effect(() => {
    channel?.addEventListener('message', read)
    window.addEventListener('focus', read)
    void read()
    return () => {
      lifecycle.abort()
      channel?.close()
      window.removeEventListener('focus', read)
      listeners.clear()
    }
  }, 'chuanqq-dsh-next-prompt: preference sync')
  ctx.on('connection/reset', read)
  registerSettings(ctx, api)
  registerComposer(ctx, api)
}
