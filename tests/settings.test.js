import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULTS, LIMITS } from '../src/config.js'
import { capabilities, chooseRoute, routeId, validNumber } from '../src/settings-model.js'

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
  assert.equal(effort, 'low')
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
