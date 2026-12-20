import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, predictionResponse } from '../index.js'
import { estimateTokens } from '../src/prediction.js'
import { createEngine } from '../src/engine.js'
import { DEFAULTS } from '../src/config.js'

function runtime({ settings, reply = '请补上导出 CSV 的回归测试', gate } = {}) {
  const requests = []
  const config = { ...DEFAULTS, ...settings }
  const llm = {
    listed: true,
    isModelInCatalog: async () => llm.listed,
    async prepareCall(config, signal, select) {
      const capabilities = { reasoning: { efforts: ['off', 'low', 'high'].map(id => ({ id })) } }
      return {
        config: select(config, capabilities),
        async *stream(options) {
          requests.push(options)
          if (gate) await gate
          signal.throwIfAborted()
          const blocks = Array.isArray(reply) ? reply : [reply]
          for (const [index, text] of blocks.entries()) {
            yield { type: 'text-delta', index, text: text.slice(0, 2) }
            yield { type: 'text-delta', index, text: text.slice(2) }
            yield { type: 'block-end', index, block: { type: 'text', text } }
          }
          yield { type: 'usage', usage: { inputTokens: 105, cacheReadTokens: 15, outputTokens: 18, reasoningTokens: 2 } }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  }
  const engine = createEngine(llm, () => config)
  const session = { id: 's', header: {}, requestContext: () => ({ provider: 'local', model: 'test' }) }
  const send = (type, data) => engine.observe(session, { type, data })
  const turn = (turn = 1, reason = 'completed') => {
    send('turn/start', { turn })
    send('user/message', { source: { kind: 'runtime' }, content: [{ type: 'text', text: 'tool catalog' }] })
    send('user/message', { source: { kind: 'user' }, content: [
      { type: 'text', text: '帮我检查 CSV 导出问题' }, { type: 'image', data: 'raw image' },
    ] })
    send('assistant/message', { turn, message: { content: [
      { type: 'text', text: 'intermediate' }, { type: 'tool-call', name: 'test' },
    ] } })
    send('tool/result', { text: 'private log' })
    send('assistant/message', { turn, message: { content: [
      { type: 'reasoning', text: 'reasoning only' },
      { type: 'text', text: '已经定位到编码问题，还缺少回归测试。' },
    ] } })
    send('turn/end', { turn, reason: { kind: reason } })
  }
  return { requests, llm, config, engine, session, turn, send,
    ask: (turn = 1, signal = new AbortController().signal) => engine.predict('s', signal, turn) }
}

test('completed human turn uses one bounded tool-free call and disjoint accounting', async () => {
  const f = runtime()
  f.turn()
  assert.equal(f.requests.length, 0)
  const [one, two] = await Promise.all([f.ask(), f.ask()])
  assert.deepEqual(one, { text: '请补上导出 CSV 的回归测试', turn: 1, candidates: ['请补上导出 CSV 的回归测试'] })
  assert.deepEqual(two, one)
  assert.deepEqual(await f.ask(), one)
  assert.equal(f.requests.length, 1)
  const [req] = f.requests
  assert.equal(req.model, 'test')
  assert.equal(req.maxTokens, 2048)
  assert.equal(req.reasoningEffort, 'high')
  assert.equal(req.tools, undefined)
  assert.equal(req.messages.length, 1)
  const context = JSON.parse(req.messages[0].content[0].text)
  assert.deepEqual(context.turns, [{ user: '帮我检查 CSV 导出问题', assistant: '已经定位到编码问题，还缺少回归测试。' }])
  assert.deepEqual(f.engine.stats, { calls: 1, suggestions: 1, inputTokens: 120, outputTokens: 18, cacheHits: 2, lastOutcome: 'suggestion', lastTurns: 1, lastCandidates: 1, lastInputEstimate: estimateTokens(req.system) + estimateTokens(req.messages[0].content[0].text) + 24 })
})

test('disabled, non-human, failed, child and stale turns never dispatch', async () => {
  const f = runtime()
  f.config.enabled = false
  f.turn()
  f.config.enabled = true
  await f.ask()
  for (const reason of ['aborted', 'blocked', 'error']) { f.turn(1, reason); await f.ask() }
  f.session.header.origin = 'subagent'
  f.turn()
  await f.ask()
  delete f.session.header.origin
  f.send('turn/start', { turn: 1 })
  f.send('turn/end', { turn: 1, reason: { kind: 'completed' } })
  await f.ask()
  f.turn(2)
  await f.ask(1)
  f.engine.forget('s')
  await f.ask(2)
  assert.equal(f.requests.length, 0)
})

function historyFixture({ origin, earlier = false, reason = 'completed', extra = [], route, reply, gate } = {}) {
  const { llm, requests, config } = runtime({ reply, gate })
  const events = [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Old prompt' }] } },
    ...(earlier ? [{ type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: 'Old answer' }] } } }] : []),
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    { type: 'turn/start', data: { turn: 2 } },
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '检查导出测试' }] } },
    { type: 'user/message', data: { source: { kind: 'system' }, content: [{ type: 'text', text: 'private' }] } },
    ...Array.from({ length: 70 }, () => ({ type: 'tool/result', data: { text: 'private' } })),
    { type: 'assistant/message', data: { turn: 2, message: { content: [{ type: 'text', text: '编码问题还有待验证' }] } } },
    { type: 'turn/end', data: { turn: 2, reason: { kind: reason } } },
    ...extra,
  ]
  const counts = { opens: 0, closes: 0, reads: 0 }
  const query = {
    async observeSession(id, options) {
      counts.opens++
      assert.equal(options.projectionMode, 'none')
      return {
        header: { id, origin }, cursor: events.length - 1, inheritedEventCount: 0,
        data: {
          getState: name => name === 'requestContext' && { value: route ?? { provider: 'local', model: 'prior' } },
          async readEvents(from, to) {
            counts.reads++
            assert.ok(from >= 0 && to - from <= 64)
            return events.slice(from, to)
          },
        },
        [Symbol.dispose]() { counts.closes++ },
      }
    },
  }
  const engine = createEngine(llm, () => config, query)
  const get = (patch = {}) => predictionResponse(engine, new AbortController().signal,
    { sessionId: 's', turn: 2, recover: true, ...patch })
  return { engine, counts, requests, get, config }
}

test('restoration requires deliberate intent and a real turn, with one read lease per concurrent request group', async () => {
  const f = historyFixture()
  for (const args of [{ recover: false }, { turn: 0 }, { turn: undefined }]) {
    const result = await f.get(args)
    assert.equal(result.headers.has('x-chuanqq-dsh-next-prompt'), false)
    assert.equal((await result.json()).text, null)
  }
  assert.equal(f.counts.opens, 0)
  const results = await Promise.all([f.get(), f.get()])
  for (const result of results) assert.ok((await result.json()).text)
  assert.deepEqual(f.counts, { opens: 1, closes: 1, reads: 3 })
  assert.equal(f.requests.length, 1)
  assert.equal(f.requests[0].model, 'prior')
  assert.deepEqual(JSON.parse(f.requests[0].messages[0].content[0].text).turns,
    [{ user: '检查导出测试', assistant: '编码问题还有待验证' }])
  f.engine.reset()
  assert.equal((await (await f.get()).json()).reason, 'already-attempted')
  assert.equal(f.requests.length, 1)
})

test('recovery cannot cross an interrupted, stale, in-progress, child or unrelated turn', async () => {
  for (const options of [{ reason: 'aborted' }, { reason: 'error' }, { origin: 'subagent' }, { origin: 'side' },
    { extra: [{ type: 'turn/start', data: { turn: 3 } }] }]) {
    const f = historyFixture(options)
    const res = await f.get()
    assert.equal(res.headers.has('x-chuanqq-dsh-next-prompt'), false)
    assert.equal((await res.json()).text, null)
    assert.equal(f.counts.closes, 1)
    assert.equal(f.requests.length, 0)
  }
  const f = historyFixture()
  await f.get({ turn: 1 })
  assert.equal(f.requests.length, 0)
})

test('stream indicates actual generation before result, with no indication on cached or skipped predictions', async () => {
  const gate = Promise.withResolvers()
  const f = historyFixture({ gate: gate.promise })
  const res = await f.get()
  assert.equal(res.headers.get('x-chuanqq-dsh-next-prompt'), 'generating')
  assert.equal(f.engine.stats.suggestions, 0)
  const second = await f.get()
  assert.equal(second.headers.get('x-chuanqq-dsh-next-prompt'), 'generating')
  gate.resolve()
  assert.ok((await res.json()).text)
  assert.ok((await second.json()).text)
  const cached = await f.get()
  assert.equal(cached.headers.has('x-chuanqq-dsh-next-prompt'), false)
  assert.ok((await cached.json()).text)
  assert.equal(f.requests.length, 1)
})

test('a disappeared pinned model cannot receive a request, including after a restart', async () => {
  const f = runtime({ settings: { provider: 'selected', model: 'fast', thinking: true, effort: 'high', maxOutputTokens: 130 } })
  f.llm.listed = false
  f.turn()
  assert.equal((await f.ask()).reason, 'no-route')
  assert.equal(f.requests.length, 0)
  f.llm.listed = true
  f.turn(2)
  await f.ask(2)
  const [req] = f.requests
  assert.equal(req.provider, 'selected')
  assert.equal(req.model, 'fast')
  assert.equal(req.reasoningEffort, 'high')
  assert.equal(req.maxTokens, 130)
  f.config.effort = 'unknown'
  f.turn(3)
  await f.ask(3)
  assert.equal(f.requests[1].reasoningEffort, 'low')
})

test('empty or invalid multi-block output is cached without an automatic retry', async () => {
  for (const reply of ['NONE', ['直接发布', '我同意']]) {
    const f = runtime({ reply })
    f.turn()
    assert.equal((await f.ask()).text, null)
    assert.equal((await f.ask()).text, null)
    assert.equal(f.requests.length, 1)
  }
})

test('two clients share work, cancellation and a newer turn cannot resurrect a stale suggestion', async () => {
  const gate = Promise.withResolvers()
  const f = runtime({ gate: gate.promise })
  f.turn()
  const tab = new AbortController()
  const left = f.ask(1, tab.signal)
  const right = f.ask()
  await Promise.resolve()
  tab.abort()
  gate.resolve()
  assert.equal((await left).text, null)
  assert.ok((await right).text)
  assert.equal(f.requests.length, 1)
  f.turn(2)
  const pending = f.ask(2)
  f.turn(3)
  assert.equal((await pending).text, null)
  assert.ok((await f.ask(3)).text)
})

test('provider failures do not expose exception text or trigger another call', async () => {
  const f = runtime()
  let count = 0
  f.llm.prepareCall = async () => { count++; throw new Error('sensitive provider message') }
  f.turn()
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await f.ask(), { turn: 1, text: null, reason: 'provider-error' })
  }
  assert.equal(count, 1)
})

test('a slow provider cannot hold up the browser or trigger a second attempt', async () => {
  const gate = Promise.withResolvers()
  const f = runtime({ gate: gate.promise, settings: { timeoutMs: 20 } })
  const guard = setTimeout(() => gate.resolve(), 1000)
  try {
    f.turn()
    assert.equal((await f.ask()).reason, 'timeout')
    assert.equal(f.requests[0].signal.aborted, true)
    assert.equal((await f.ask()).text, null)
    assert.equal(f.requests.length, 1)
  } finally {
    clearTimeout(guard)
    gate.resolve()
  }
})

test('disabling cancels the inflight stream and discards the retained turn', async () => {
  const gate = Promise.withResolvers()
  const f = runtime({ gate: gate.promise })
  f.turn()
  const pending = f.ask()
  await Promise.resolve()
  f.config.enabled = false
  f.engine.reset()
  assert.equal(f.requests[0].signal.aborted, true)
  gate.resolve()
  assert.equal((await pending).text, null)
  f.config.enabled = true
  assert.equal((await f.ask()).reason, 'unavailable')
  assert.equal(f.requests.length, 1)
})

test('host settings validate the selected route, survive reload and remain accessible without a catalog', async () => {
  let stored, route
  const listeners = {}
  const ctx = {
    storageDomain: { async open(spec) {
      stored = stored ? spec.global.schema.parse(stored) : spec.global.initial
      return { global: { get: () => stored, set: async data => { stored = data } }, close() {} }
    } },
    modelController: { async catalog() {
      return { groups: [{ id: 'local', models: [{ id: 'fast', name: 'Fast', reasoning: { efforts: [{ id: 'off' }] } }] }] }
    } },
    connection: { fetch: { register(value) { route = value; return () => {} } } },
    effect(start) { return start() },
    on(name, callback) { listeners[name] = callback },
    llm: { isModelInCatalog: async (provider, model) => provider === 'local' && model === 'fast' },
  }
  await apply(ctx)
  const call = body => route.fetch(new Request('http://localhost' + route.path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  const save = changes => call({ op: 'save', settings: { ...DEFAULTS, ...changes } })
  const snapshot = await (await call({ op: 'load' })).json()
  assert.deepEqual(snapshot.models, [{ provider: 'local', model: 'fast', label: 'Fast', efforts: ['off'] }])
  assert.deepEqual(snapshot.settings, DEFAULTS)
  assert.equal(snapshot.settings.acceptKey, 'Tab')
  delete stored.acceptKey
  await apply(ctx)
  assert.equal(stored.acceptKey, 'Tab')
  assert.equal((await save({ acceptKey: 'Enter' })).status, 400)
  for (const acceptKey of ['ArrowRight', 'Alt+ArrowRight', 'none', 'Tab']) {
    assert.equal((await save({ acceptKey })).status, 200)
    await apply(ctx)
    assert.equal((await (await call({ op: 'read' })).json()).acceptKey, acceptKey)
  }
  for (const patch of [{ model: 'fast' }, { model: 'absent', provider: 'local' }, { extra: true },
    { enabled: 'true' }, { contextBudget: 128 }, { maxOutputTokens: 1.5 }, { timeoutMs: 999999 }]) {
    assert.equal((await save(patch)).status, 400)
  }
  assert.equal((await call({ op: 'predict', sessionId: 's', draft: 'forbidden' })).status, 400)
  assert.equal((await save({ model: 'fast', provider: 'local', maxOutputTokens: 96 })).status, 200)
  await apply(ctx)
  assert.equal((await (await call({ op: 'read' })).json()).maxOutputTokens, 96)
  ctx.modelController.catalog = async () => { throw new Error('offline') }
  assert.deepEqual((await (await call({ op: 'load' })).json()).models, [])
  assert.equal((await save({ enabled: false })).status, 200)
  assert.equal(stored.enabled, false)
})

test('one streamed call yields multiple suggestions across live turns and clears stale statistics', async () => {
  const f = runtime({ reply: ['请对比 CSV 编码方案', '如何做回归测试？\n补充 Excel 的兼容性说明', '请直接发布'] })
  for (let i = 1; i <= 12; i++) f.turn(i)
  const result = await f.ask(12)
  assert.equal(result.candidates.length, 3)
  assert.equal(result.text, result.candidates[0])
  assert.deepEqual(await f.ask(12), result)
  assert.equal(f.requests.length, 1)
  const input = JSON.parse(f.requests[0].messages[0].content[0].text)
  assert.equal(input.turns.length, 10)
  assert.equal(input.style.samples, 12)
  assert.doesNotMatch(JSON.stringify(input), /private|reasoning|image|intermediate|tool catalog/)
  assert.equal(f.engine.stats.lastCandidates, 3)
  f.config.provider = 'gone'
  f.config.model = 'missing'
  f.llm.listed = false
  f.turn(13)
  assert.equal((await f.ask(13)).reason, 'no-route')
  assert.equal(f.engine.stats.lastCandidates, 0)
  assert.equal(f.engine.stats.lastTurns, 0)
})

test('restored conversation keeps valid pairs in chronological order, without runtime payloads', async () => {
  const f = historyFixture({ earlier: true })
  await f.get()
  const input = JSON.parse(f.requests[0].messages[0].content[0].text)
  assert.deepEqual(input.turns, [
    { user: 'Old prompt', assistant: 'Old answer' },
    { user: '检查导出测试', assistant: '编码问题还有待验证' },
  ])
  assert.equal(input.style.samples, 2)
  assert.equal(f.counts.closes, 1)
  assert.doesNotMatch(JSON.stringify(input), /private/)
})

test('five full drafts share a single configured generation, including a candidate over 1,024 characters', async () => {
  const items = [
    '先对比不同 CSV 编码方案在 Excel 里的表现，讲清楚各自的兼容性取舍。',
    '如何验证中文文件导出后再导入的效果？给出检查流程和预期结果。',
    '如果编码没有问题，还有哪些原因会导致乱码？请按排查顺序列出。',
    '能说明一下当前回归测试的覆盖范围吗？重点标记还没验证的边界情况。',
    Array.from({ length: 100 }, (_, i) => '请对比第' + i + '组数据的差异，').join('') + '最后给出结论。',
  ]
  const f = runtime({
    reply: JSON.stringify(items),
    settings: { candidates: 5, maxOutputTokens: 4096, maxChars: 2000, ranking: 'model', style: 'off' },
  })
  f.turn()
  const result = await f.ask()
  assert.deepEqual(result.candidates, items)
  assert.deepEqual(await f.ask(), result)
  assert.equal(f.requests.length, 1)
  assert.equal(f.requests[0].maxTokens, 4096)
  assert.match(f.requests[0].system, /偏详细.*给出 5 条.*2000 个字符/s)
  assert.equal(f.engine.stats.lastCandidates, 5)
})
