import { LIMITS, PRESETS, PROFILE_KEYS } from './config.js'

export function editSettings(draft, patch) {
  if (patch.preset) {
    // A preset never changes the provider, interaction preferences or extra guidance.
    if (patch.preset === 'custom') return { ...draft.customProfile, ...patch }
    return { ...PRESETS[patch.preset], ...patch }
  }
  if (!PROFILE_KEYS.some(key => key in patch && patch[key] !== draft[key])) return patch
  const edited = { ...draft, ...patch }
  const customProfile = Object.fromEntries(PROFILE_KEYS.map(k => [k, edited[k]]))
  const valid = PROFILE_KEYS.every(k => !(k in LIMITS) || validNumber(k, edited[k]))
  return { ...patch, preset: 'custom', ...(valid ? { customProfile } : {}) }
}

// Different providers may expose the same model ID. Keep the exact pair in
// the select value, even when either half contains ':' or '/'.
export const routeId = ({ provider, model }) => model ? JSON.stringify([provider, model]) : ''
const isOff = effort => effort === 'off' || effort === 'none'

export function capabilities(models, draft) {
  const key = routeId(draft)
  const selected = key && models.find(item => routeId(item) === key)
  // In follow mode the session's provider can change. Show the union of
  // known levels and let the host resolve the chosen level for each call.
  const levels = key ? selected?.efforts ?? [] : models.flatMap(item => item.efforts)
  const choices = [...new Set(levels.filter(level => !isOff(level)))]
  return {
    missing: !!key && !selected,
    choices,
    effort: choices.includes(draft.effort) ? draft.effort : choices[0],
    canDisable: levels.some(isOff),
  }
}

export function chooseRoute(models, draft, value) {
  const route = models.find(item => routeId(item) === value)
  // A stale click after a catalogue refresh must not reroute to another provider.
  if (value && !route) return {}
  const patch = { provider: route?.provider ?? '', model: route?.model ?? '' }
  const { effort } = capabilities(models, { ...draft, ...patch })
  if (!effort) patch.thinking = false
  else if (effort !== draft.effort) patch.effort = effort
  return patch
}

export function validNumber(field, value) {
  const [min, max] = LIMITS[field]
  return Number.isInteger(value) && value >= min && value <= max
}
