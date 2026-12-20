import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createController, emptyDraft, suggestionGesture } from '../src/composer-controller.js'

function fixture(t, trigger = 'prefetch') {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const settings = { trigger, enabled: true, delayMs: 300 }
  const view = {
    running: false, turn: 3, revision: 1, eligible: true,
    editor: { focus() {} }, engaged: true, intent: false,
  }
  const calls = [], edits = [], cache = new Map()
  let offer = null, generating = false
  const actions = {
    captureInsertion: () => ({ start: 0, end: 0, draftRev: view.revision }),
    insertText(text, span) { edits.push({ text, span }); return true },
    submit() { assert.fail('Predictions must never submit') },
  }
  function mount(sessionId = 'main') {
    const controller = createController({
      sessionId, cache, inputActions: actions, read: () => view,
      display(next) { offer = next },
      setGenerating(next) { generating = next },
      api: {
        getSettings: () => settings,
        predict(id, signal, turn, options) {
          const { promise, resolve, reject } = Promise.withResolvers()
          calls.push({ id, signal, turn, resolve, reject, ...options })
          return promise
        },
      },
    })
    controller.sync()
    return controller
  }
  const controller = mount()
  function change(patch) { Object.assign(view, patch); controller.sync() }
  function settle() {
    change({ running: true, turn: view.turn + 1 })
    change({ running: false })
  }
  function tick(ms = 300) { t.mock.timers.tick(ms) }
  async function reply(text) {
    const call = calls.at(-1)
    call.resolve({ text, turn: call.turn })
    await Promise.resolve()
  }
  return { view, calls, edits, settings, actions, mount, controller, change, settle, tick, reply,
    offer: () => offer, generating: () => generating }
}

test('manual focus catches up after reopening a conversation in either trigger mode', async t => {
  const f = fixture(t)
  f.tick(1000)
  assert.equal(f.calls.length, 0, 'autofocus must not bill a restored thread')
  f.change({ intent: true })
  f.tick(299)
  assert.equal(f.calls.length, 0)
  f.tick(1)
  assert.equal(f.calls[0].recover, true)
  assert.equal(f.calls[0].turn, 3)
  await f.reply('检查导出流程')
  assert.equal(f.offer().text, '检查导出流程')
  f.controller.stop()
  const other = f.mount('new')
  f.settings.trigger = 'intent'
  f.tick()
  assert.equal(f.calls[1].recover, true)
  other.stop()
})

test('never generates on a blank thread, can catch up when a busy composer becomes empty', async t => {
  const f = fixture(t)
  f.change({ turn: undefined, intent: true })
  f.tick()
  assert.equal(f.calls.length, 0)
  f.change({ eligible: false, running: true, turn: 4, intent: false })
  f.change({ running: false })
  f.change({ eligible: true })
  f.tick()
  assert.equal(f.calls.length, 0)
  f.change({ intent: true })
  f.tick()
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].recover, true)
})

test('a missed turn at host startup can be recovered explicitly without retrying paid results', async t => {
  const f = fixture(t)
  f.settle()
  f.tick()
  f.calls[0].resolve({ turn: null, text: null, reason: 'unavailable' })
  await Promise.resolve()
  f.tick()
  assert.equal(f.calls.length, 1)
  f.change({ intent: true })
  f.tick()
  assert.equal(f.calls[1].recover, true)
  f.calls[1].resolve({ turn: 4, text: null, reason: 'truncated' })
  await Promise.resolve()
  f.change({ intent: false })
  f.change({ intent: true })
  f.tick()
  assert.equal(f.calls.length, 2)
})

test('only an active model call displays progress and completion or cancellation clears it', async t => {
  const f = fixture(t)
  f.settle()
  assert.equal(f.generating(), false)
  f.tick()
  assert.equal(f.generating(), false)
  f.calls[0].onStart()
  assert.equal(f.generating(), true)
  await f.reply('检查兼容性')
  assert.equal(f.generating(), false)
  assert.equal(f.offer().text, '检查兼容性')
  f.settle()
  f.tick()
  f.calls[1].onStart()
  assert.equal(f.generating(), true)
  f.change({ eligible: false })
  assert.equal(f.generating(), false)
  f.calls[1].onStart()
  await f.reply('晚到的结果')
  assert.equal(f.generating(), false)
  assert.equal(f.offer(), null)
})

test('empty, failed and dismissed responses do not leave a loading state or trigger on refocus', async t => {
  const f = fixture(t)
  for (const result of ['dismiss', 'failure', 'empty']) {
    f.settle()
    f.tick()
    const call = f.calls.at(-1)
    call.onStart()
    if (result === 'dismiss') {
      assert.equal(f.controller.act('dismiss'), true)
      assert.equal(call.signal.aborted, true)
    }
    if (result === 'failure') call.reject(new Error('failed'))
    else await f.reply(null)
    await Promise.resolve()
    assert.equal(f.generating(), false)
    f.change({ intent: true })
    f.tick()
    assert.equal(f.calls.at(-1), call)
  }
})

test('empty draft excludes whitespace, command chips, queued input, references and attachments', () => {
  const plain = { phase: 'plain', draft: '' }
  assert.equal(emptyDraft(plain), true)
  for (const patch of [{ draft: ' ' }, { phase: 'sending' }, { phase: 'claimed' }, { claim: {} },
    { queue: [{}] }, { occurrences: [{}] }, { attachmentIds: ['image'] }]) {
    assert.equal(emptyDraft({ ...plain, ...patch }), false)
  }
})

test('Tab respects indentation, IME, key repeats and existing keyboard owners', () => {
  const tab = { key: 'Tab' }
  assert.equal(suggestionGesture(tab), 'accept')
  for (const patch of [{ isComposing: true }, { keyCode: 229 }, { defaultPrevented: true },
    { shiftKey: true }, { repeat: true }, { metaKey: true }, { key: 'Enter' }]) {
    assert.equal(suggestionGesture({ ...tab, ...patch }), undefined)
  }
})

test('only the configured shortcut matches, Esc remains available with button-only acceptance', () => {
  const events = { Tab: { key: 'Tab' }, ArrowRight: { key: 'ArrowRight' },
    'Alt+ArrowRight': { key: 'ArrowRight', altKey: true } }
  for (const binding of [...Object.keys(events), 'none']) {
    for (const [name, event] of Object.entries(events)) {
      assert.equal(suggestionGesture(event, binding), name === binding ? 'accept' : undefined)
      for (const guard of ['ctrlKey', 'metaKey', 'shiftKey', 'repeat', 'isComposing', 'defaultPrevented']) {
        assert.equal(suggestionGesture({ ...event, [guard]: true }, binding), undefined)
      }
    }
    assert.equal(suggestionGesture({ key: 'Escape' }, binding), 'dismiss')
    assert.equal(suggestionGesture({ key: 'Tab', altKey: true }, binding), undefined)
    assert.equal(suggestionGesture({ key: 'Enter' }, binding), undefined)
  }
})

test('no history requests, one prefetched result, hover and clear redisplay without new calls', async t => {
  const f = fixture(t)
  f.tick(2000)
  assert.equal(f.calls.length, 0)
  f.change({ engaged: false, intent: false })
  f.settle()
  f.tick(299)
  assert.equal(f.calls.length, 0)
  f.tick(1)
  assert.equal(f.calls[0].turn, 4)
  await f.reply('补充回归测试')
  assert.equal(f.offer(), null)
  for (let i = 0; i < 10; i++) {
    f.change({ engaged: true })
    assert.equal(f.offer().text, '补充回归测试')
    f.change({ engaged: false })
    assert.equal(f.offer(), null)
  }
  f.change({ engaged: true, eligible: false, revision: 2 })
  assert.equal(f.offer(), null)
  f.change({ eligible: true, revision: 3 })
  assert.equal(f.offer().text, '补充回归测试')
  f.tick()
  assert.equal(f.calls.length, 1)
})

test('intent trigger ignores autofocus and short hover, Esc persists across remounts', async t => {
  const f = fixture(t, 'intent')
  f.change({ intent: false })
  f.settle()
  f.tick()
  f.change({ intent: true })
  f.tick(180)
  f.change({ intent: false })
  f.tick()
  assert.equal(f.calls.length, 0)
  f.change({ intent: true })
  f.tick()
  await f.reply('增加两个边界用例')
  assert.equal(f.controller.act('dismiss'), true)
  f.controller.stop()
  const resumed = f.mount()
  f.tick()
  assert.equal(f.offer(), null)
  assert.equal(f.calls.length, 1)
  resumed.stop()
})

test('accept checks the live editor and revision, edits once and never calls submit', async t => {
  const f = fixture(t)
  f.settle()
  f.tick()
  await f.reply('仅修正文案')
  const capture = f.actions.captureInsertion
  f.actions.captureInsertion = () => ({ start: 0, end: 0, draftRev: 2 })
  assert.equal(f.controller.act('accept'), false)
  f.actions.captureInsertion = capture
  f.view.eligible = false
  assert.equal(f.controller.act('accept'), false)
  assert.equal(f.edits.length, 0)
  f.change({ eligible: true })
  assert.equal(f.controller.act('accept'), true)
  assert.equal(f.controller.act('accept'), false)
  assert.equal(f.edits.length, 1)
  assert.equal(f.edits[0].text, '仅修正文案')
})

test('editing, changing turns, disabling and leaving cancel pending calls and reject late results', async t => {
  const f = fixture(t)
  for (const interrupt of [
    () => f.change({ eligible: false }),
    () => f.change({ revision: 2 }),
    () => f.change({ running: true }),
    () => { f.settings.enabled = false; f.controller.sync() },
    () => f.controller.stop(),
  ]) {
    f.settings.enabled = true
    f.change({ eligible: true })
    f.settle()
    f.tick()
    assert.equal(f.calls.at(-1).signal.aborted, false)
    interrupt()
    assert.equal(f.calls.at(-1).signal.aborted, true)
    await f.reply('迟到结果')
    assert.equal(f.offer(), null)
  }
})

test('suppresses ineligible turns, empty responses, failures and wrong-turn responses', async t => {
  const f = fixture(t)
  f.change({ eligible: false })
  f.settle()
  f.change({ eligible: true })
  f.tick()
  assert.equal(f.calls.length, 0)
  for (const result of [null, 'error', 'wrong']) {
    f.settle()
    f.tick()
    const call = f.calls.at(-1)
    if (result === 'error') call.reject(new Error('timed out'))
    else if (result === 'wrong') call.resolve({ text: '另一轮', turn: call.turn - 1 })
    else await f.reply(null)
    await Promise.resolve()
    f.change({ engaged: false })
    f.change({ engaged: true })
    f.tick()
    assert.equal(f.offer(), null)
  }
  assert.equal(f.calls.length, 3)
})

test('restoring a session shows only its own turn, preference changes retire the cached text', async t => {
  const f = fixture(t)
  f.settle()
  f.tick()
  await f.reply('保留这条建议')
  f.controller.stop()
  const other = f.mount('different')
  assert.equal(f.offer(), null)
  other.stop()
  const restored = f.mount()
  assert.equal(f.offer().text, '保留这条建议')
  f.settings.model = 'another-model'
  restored.settingsChanged()
  assert.equal(f.offer(), null)
  restored.stop()
  f.mount()
  f.tick()
  assert.equal(f.offer(), null)
  assert.equal(f.calls.length, 1)
})

test('multi-suggestion cycling wraps, survives remount, and inserts only the chosen draft', async t => {
  const f = fixture(t)
  f.settle()
  f.tick()
  const candidates = ['比较编码方案', '验证兼容性', '列出影响范围']
  f.calls[0].resolve({ turn: 4, text: candidates[0], candidates })
  await Promise.resolve()
  assert.equal(f.offer().total, 3)
  assert.equal(f.controller.act('previous'), true)
  assert.equal(f.offer().text, candidates[2])
  f.controller.act('next')
  f.controller.act('next')
  f.change({ eligible: false })
  assert.equal(f.offer(), null)
  f.change({ eligible: true })
  assert.equal(f.offer().index, 1)
  f.controller.stop()
  const other = f.mount()
  f.tick(500)
  assert.equal(f.calls.length, 1)
  assert.equal(f.offer().text, candidates[1])
  assert.equal(other.act('accept'), true)
  assert.deepEqual(f.edits.map(e => e.text), [candidates[1]])
  assert.equal(f.offer(), null)
  assert.equal(other.act('next'), false)
})

test('cycle keys are optional and avoid modifiers, auto repeat and IME', () => {
  const event = { key: 'ArrowDown', altKey: true }
  assert.equal(suggestionGesture(event), 'next')
  assert.equal(suggestionGesture({ key: 'ArrowUp', ctrlKey: true }, 'none', 'ctrl'), 'previous')
  assert.equal(suggestionGesture(event, 'Tab', 'none'), undefined)
  for (const key of ['shiftKey', 'ctrlKey', 'metaKey', 'isComposing', 'repeat', 'defaultPrevented']) {
    assert.equal(suggestionGesture({ ...event, [key]: true }), undefined)
  }
})
