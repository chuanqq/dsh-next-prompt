import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULTS, LIMITS, PRESETS, predictionSettingsChanged } from '../src/config.js'
import { capabilities, chooseRoute, editSettings, routeId, validNumber } from '../src/settings-model.js'

import { settingsSchema } from '../index.js'

const flash = { provider: 'one', model: 'flash', efforts: ['off', 'low', 'high', 'max'] }
const alternate = { provider: 'two', model: 'flash', efforts: ['none', 'medium', 'high'] }
const fixed = { provider: 'three', model: 'simple', efforts: [] }
const models = [flash, alternate, fixed]

test('the model dropdown keeps route identity when providers share model names', () => {
  assert.equal(routeId(DEFAULTS), '')
  assert.notEqual(routeId(flash), routeId(alternate))
  assert.notEqual(routeId({ provider: 'a:b', model: 'c' }), routeId({ provider: 'a', model: 'b:c' }))
  assert.deepEqual(chooseRoute(models, DEFAULTS, routeId(flash)), { provider: 'one', model: 'flash' })
})

test('follow mode merges effort choices without exposing off and none as reasoning levels', () => {
  const { missing, choices, effort } = capabilities(models, DEFAULTS)
  assert.equal(missing, false)
  assert.deepEqual(choices, ['low', 'high', 'max', 'medium'])
  assert.equal(effort, 'high')
  assert.deepEqual(capabilities([], DEFAULTS).choices, [])
  assert.deepEqual(chooseRoute(models, { ...DEFAULTS, ...flash }, ''), { provider: '', model: '' })
})

test('switching models preserves supported efforts or selects the first supported level', () => {
  const draft = { ...DEFAULTS, ...flash, thinking: true, effort: 'max' }
  const patch = chooseRoute(models, draft, routeId(alternate))
  assert.deepEqual(patch, { provider: 'two', model: 'flash', effort: 'medium' })
  assert.equal(capabilities(models, { ...draft, ...patch }).canDisable, true)
  assert.equal(chooseRoute(models, { ...draft, effort: 'high' }, routeId(alternate)).effort, undefined)
  assert.equal(chooseRoute(models, draft, routeId(fixed)).thinking, false)
  assert.equal(capabilities(models, fixed).canDisable, false)
})

test('a removed model stays unavailable and a stale click cannot silently reroute', () => {
  const result = capabilities([flash], alternate)
  assert.equal(result.missing, true)
  assert.deepEqual(result.choices, [])
  assert.deepEqual(chooseRoute([flash], DEFAULTS, routeId(alternate)), {})
})

test('editable integer budgets and timing fields have the same bounds as the host', () => {
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    for (const value of [min, max, DEFAULTS[key]]) assert.equal(validNumber(key, value), true)
    for (const value of ['', NaN, min - 1, max + 1, min + 0.1]) assert.equal(validNumber(key, value), false)
  }
})

test('legacy settings survive preset changes, including the custom budget and non-profile preferences', () => {
  let state = settingsSchema.parse({
    enabled: true, model: 'flash', provider: 'one', trigger: 'intent', acceptKey: 'ArrowRight',
    contextBudget: 8192, maxOutputTokens: 1024, delayMs: 300, timeoutMs: 10000,
    maxChars: 180, effort: 'high', thinking: true,
  })
  const change = patch => { state = settingsSchema.parse({ ...state, ...editSettings(state, patch) }) }
  assert.equal(state.preset, 'custom')
  assert.equal(state.candidates, 1)
  assert.equal(state.customProfile.maxOutputTokens, 1024)
  change({ cycleKeys: 'ctrl', guidance: '先问原因' })
  for (const [preset, profile] of Object.entries(PRESETS)) {
    change({ preset })
    for (const [key, value] of Object.entries(profile)) assert.equal(state[key], value)
    assert.equal(state.model, 'flash')
    assert.equal(state.acceptKey, 'ArrowRight')
    assert.equal(state.guidance, '先问原因')
    assert.equal(state.trigger, 'intent')
    assert.equal(state.cycleKeys, 'ctrl')
  }
  change({ preset: 'custom' })
  assert.equal(state.maxOutputTokens, 1024)
  change({ preset: 'quality' })
  change({ candidates: 5 })
  assert.equal(state.preset, 'custom')
  change({ preset: 'economy' })
  change({ preset: 'custom' })
  assert.equal(state.candidates, 5)
  assert.equal(state.historyTurns, 10)
  assert.equal(predictionSettingsChanged(state, { ...state, cycleKeys: 'none' }), false)
  assert.equal(predictionSettingsChanged(state, { ...state, candidates: 2 }), true)
})

test('host validates extended settings and normalizes a changed preset', () => {
  assert.deepEqual(settingsSchema.parse(DEFAULTS), DEFAULTS)
  assert.equal(settingsSchema.parse({ ...DEFAULTS, style: 'off' }).preset, 'custom')
  for (const patch of [{ candidates: 6 }, { historyTurns: 21 }, { memoryBudget: -1 },
    { style: 'external' }, { contextBudget: 32769 }, { guidance: 'n'.repeat(501) },
    { cycleKeys: 'Tab' }, { filter: 'disabled' }, { ranking: 'off' }, { preset: 'fast' }]) {
    assert.equal(settingsSchema.safeParse({ ...DEFAULTS, ...patch }).success, false)
  }
})

test('previous presets get higher caps without replacing old custom settings', () => {
  const custom = { ...PRESETS.quality, candidates: 4, maxChars: 500, effort: 'max', maxOutputTokens: 4096, style: 'off' }
  const { lengthPreference, ...old } = DEFAULTS
  assert.equal(lengthPreference, 'detailed')
  for (const [preset, maxChars] of Object.entries({ economy: 80, balanced: 200, quality: 400 })) {
    const current = settingsSchema.parse({ ...old, ...PRESETS[preset], preset, maxChars, customProfile: custom })
    assert.equal(current.preset, preset)
    assert.equal(current.maxChars, PRESETS[preset].maxChars)
    assert.deepEqual(current.customProfile, custom)
    assert.equal(current.lengthPreference, 'detailed')
  }
  const migrated = settingsSchema.parse({ ...old, ...custom, preset: 'custom', customProfile: custom })
  assert.equal(migrated.maxChars, 500)
  assert.deepEqual(migrated.customProfile, custom)
  assert.equal(migrated.lengthPreference, 'detailed')
  assert.equal(settingsSchema.parse({ ...DEFAULTS, maxChars: 400 }).preset, 'custom')
})

test('the UI and host accept 1 through 5 candidates and independent length preferences', () => {
  let draft = { ...DEFAULTS }
  for (const n of [1, 2, 3, 4, 5]) {
    draft = settingsSchema.parse({ ...draft, ...editSettings(draft, { candidates: n, maxChars: 2000 }) })
    assert.equal(draft.candidates, n)
    assert.equal(draft.customProfile.candidates, n)
    assert.equal(draft.customProfile.maxChars, 2000)
    for (const lengthPreference of ['auto', 'concise', 'detailed']) {
      const next = settingsSchema.parse({ ...draft, ...editSettings(draft, { lengthPreference }) })
      assert.equal(next.lengthPreference, lengthPreference)
      assert.equal(predictionSettingsChanged(draft, next), lengthPreference !== draft.lengthPreference)
    }
  }
  for (const patch of [{ candidates: 0 }, { candidates: 6 }, { candidates: 1.5 },
    { maxChars: 2001 }, { lengthPreference: 'minimum' }]) {
    assert.equal(settingsSchema.safeParse({ ...DEFAULTS, ...patch }).success, false)
  }
})
