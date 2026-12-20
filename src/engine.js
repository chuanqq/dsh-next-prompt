import { buildPrediction, rankCandidates, retainedPair } from './prediction.js'

// Browser requests carry only identifiers. Live and restored turns use the
// same human-source and final-text filters.
const MAX_MESSAGE = 96 * 1024
function plainText(blocks) {
  let text = ''
  for (const block of blocks) {
    if (block.type !== 'text') continue
    if (text) text += '\n'
    if (text.length + block.text.length > MAX_MESSAGE) return null
    text += block.text
  }
  return text.trim()
}

function selectEffort(model, settings) {
  const efforts = model.reasoning?.efforts.map(item => item.id) ?? []
  const off = id => id === 'off' || id === 'none'
  if (!settings.thinking) return efforts.find(off)
  const levels = efforts.filter(id => !off(id))
  return levels.includes(settings.effort) ? settings.effort : levels[0]
}

function empty(turn, reason) {
  return { text: null, turn, reason }
}

function historyDepth(settings) {
  return Math.max(settings.historyTurns, settings.style === 'off' ? 0 : settings.styleSamples)
}

function newTurn(sessionId, turn) {
  return {
    sessionId, turn, user: '', assistant: '', ready: false, history: [],
    controller: new AbortController(), readers: 0, listeners: new Set(),
  }
}

function appendMessage(state, { type, data }) {
  if (type === 'user/message' && data.source.kind === 'user') {
    const text = plainText(data.content)
    if (text === null || state.user.length + text.length > MAX_MESSAGE) return false
    if (text) state.user = state.user ? state.user + '\n' + text : text
  } else if (type === 'assistant/message' && data.turn === state.turn) {
    const blocks = data.message.content
    state.assistant = data.interrupted || blocks.some(b => b.type === 'tool-call') ? '' : plainText(blocks)
  }
  return true
}

function supported(header) {
  return header.origin !== 'subagent' && header.origin !== 'side'
}

// Work backwards in a read-only snapshot. Only keep user text and the final
// reply, never tool payloads, previous branches or interrupted work.
async function readConversation(query, state, settings, signal) {
  const snapshot = await query.observeSession(state.sessionId, { projectionMode: 'none', signal })
  try {
    if (!supported(snapshot.header) || snapshot.header.id !== state.sessionId) return false
    const end = snapshot.cursor + 1
    const floor = snapshot.inheritedEventCount
    const lower = Math.max(floor, end - 4096)
    const depth = historyDepth(settings)
    const rows = []
    let pair, route
    outer: for (let to = end; to > lower;) {
      const from = Math.max(lower, to - 64)
      signal.throwIfAborted()
      const page = await snapshot.data.readEvents(from, to)
      signal.throwIfAborted()
      for (let index = page.length - 1; index >= 0; index--) {
        const event = page[index]
        const { type, data } = event
        if (type === 'turn/end') {
          if (pair || (!rows.length && (data.turn !== state.turn || data.reason.kind !== 'completed'))) return false
          pair = { turn: data.turn, user: '', assistant: '', skip: data.reason.kind !== 'completed' }
        } else if (type === 'turn/start') {
          if (pair?.turn !== data.turn) return false
          if (!pair.skip && pair.user && pair.assistant) {
            rows.push(pair)
            if (rows.length >= depth || pair.turn === 1) break outer
          } else if (!rows.length) return false
          pair = undefined
        } else if (type === 'request/context') {
          route ??= data
        } else if (type === 'assistant/message' || (type === 'user/message' && data.source.kind === 'user')) {
          if (!pair) return false
          if (pair.skip) continue
          if (type === 'user/message') {
            const value = plainText(data.content)
            if (value === null || pair.user.length + value.length > MAX_MESSAGE) pair.skip = true
            else if (value) pair.user = pair.user ? value + '\n' + pair.user : value
          } else if (!pair.seenAssistant) {
            pair.seenAssistant = true
            if (!appendMessage(pair, event)) pair.skip = true
          }
        }
      }
      to = from
    }
    if (!rows.length) return false
    const [latest, ...previous] = rows
    if (state.restoring) {
      state.user = latest.user
      state.assistant = latest.assistant
      state.route = route ?? snapshot.data.getState('requestContext')?.value
    }
    state.history = previous.reverse().map(retainedPair).filter(Boolean)
    if (rows.at(-1).turn === 1) {
      state.goal = state.history[0]?.user
    } else if (settings.memoryBudget && !state.goal) {
      // A distant original goal is background only. Look inside the first
      // own turn, without copying a fork's inherited messages.
      const head = await snapshot.data.readEvents(floor, Math.min(end, floor + 64))
      signal.throwIfAborted()
      let goal
      for (const event of head) {
        if (event.type === 'turn/end') {
          if (event.data.reason.kind === 'completed') state.goal = goal
          break
        }
        if (event.type === 'user/message' && event.data.source.kind === 'user') {
          goal ??= plainText(event.data.content)
        }
      }
    }
    return true
  } finally {
    snapshot[Symbol.dispose]()
  }
}

async function generate(llm, state, settings, stats, signal) {
  const { turn, sessionId, user, assistant, history, goal } = state
  const route = settings.provider ? settings : state.route
  if (!route?.provider || !route.model) return empty(turn, 'no-route')
  const { provider, model } = route
  const context = { ...settings, user, assistant, history, goal }
  const prompt = buildPrediction(context)
  if (!prompt) return empty(turn, 'no-context')
  // DSH also permits requests to unlisted model IDs. A pinned selection is
  // only valid while the provider still advertises it in the DSH catalog.
  if (settings.provider && !await llm.isModelInCatalog(provider, model)) return empty(turn, 'no-route')
  signal.throwIfAborted()
  state.inputEstimate = prompt.estimatedTokens
  state.turnCount = prompt.turnCount
  const call = await llm.prepareCall(
    { provider, model, maxTokens: settings.maxOutputTokens }, signal,
    (controls, info) => {
      const effort = selectEffort(info, settings)
      return effort === undefined ? controls : { ...controls, reasoningEffort: effort }
    },
  )
  signal.throwIfAborted()
  stats.calls++
  state.started = true
  for (const notify of state.listeners) notify()
  state.listeners.clear()
  const answer = new Map()
  let finish, usage
  try {
    for await (const chunk of call.stream({
      ...call.config,
      system: prompt.system,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt.input }] }],
      signal, sessionId, purpose: 'chuanqq-dsh-next-prompt',
    })) {
      signal.throwIfAborted()
      if (chunk.type === 'text-delta') answer.set(chunk.index, (answer.get(chunk.index) ?? '') + chunk.text)
      // A block-end is authoritative, even if the adapter also sent deltas.
      if (chunk.type === 'block-end' && chunk.block.type === 'text') answer.set(chunk.index, chunk.block.text)
      if (chunk.type === 'usage') usage = chunk.usage
      if (chunk.type === 'finish') finish = chunk.reason.kind
    }
  } finally {
    if (usage) {
      stats.inputTokens += (usage.inputTokens ?? 0) + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
      stats.outputTokens += usage.outputTokens ?? 0
    }
  }
  signal.throwIfAborted()
  if (finish !== 'stop') return empty(turn, finish === 'max-tokens' ? 'truncated' : 'incomplete')
  const candidates = rankCandidates(Array.from(answer.values()).join('\n'), context, prompt)
  if (!candidates.length) return empty(turn, 'no-suggestion')
  stats.suggestions++
  return { turn, text: candidates[0], candidates }
}

// The shared call lives for one turn, including empty results and failures.
// A disconnected tab must not cancel the same request in another tab.
async function join(state, signal, onStart) {
  state.readers++
  if (!state.done && onStart) {
    if (state.started) onStart()
    else state.listeners.add(onStart)
  }
  let departed = false
  function leave() {
    if (departed) return
    departed = true
    state.listeners.delete(onStart)
    if (--state.readers === 0 && !state.done) state.controller.abort()
  }
  signal.addEventListener('abort', leave, { once: true })
  try {
    const result = await state.result
    return signal.aborted || state.controller.signal.aborted ? empty(state.turn, 'cancelled') : result
  } finally {
    signal.removeEventListener('abort', leave)
    leave()
  }
}

export function createEngine(llm, getSettings, sessionQuery) {
  const turns = new Map()
  // Keep a small non-text ledger across settings changes and session eviction.
  const lastCalls = new Map()
  const stats = { calls: 0, suggestions: 0, inputTokens: 0, outputTokens: 0, cacheHits: 0, lastOutcome: null }

  function forget(id) {
    turns.get(id)?.controller.abort()
    turns.delete(id)
  }
  function reset() {
    for (const id of turns.keys()) forget(id)
  }

  function observe(session, event) {
    const { data, type } = event
    if (type !== 'turn/start' && type !== 'turn/end' && type !== 'user/message' && type !== 'assistant/message') return
    if (!getSettings().enabled || !supported(session.header)) return
    const { id } = session
    const state = turns.get(id)
    if (type === 'turn/start') {
      const prior = state?.ready && !state.restoring ? retainedPair(state) : null
      const settings = getSettings()
      const depth = historyDepth(settings)
      const history = prior && depth > 1 ? [...state.history, prior].slice(1 - depth) : []
      const goal = settings.memoryBudget ? state?.goal || (state?.turn === 1 ? prior?.user : undefined) : undefined
      forget(id)
      turns.set(id, { ...newTurn(id, data.turn), history, goal })
      return
    }
    if (!state || state.ready || state.restoring) return
    if (!appendMessage(state, event)) return forget(id)
    if (type === 'turn/end') {
      if (data.turn !== state.turn || data.reason.kind !== 'completed' || !state.user || !state.assistant) {
        return forget(id)
      }
      state.ready = true
      state.route = session.requestContext()
    }
  }

  async function predict(sessionId, signal, expectedTurn, { recover = false, onStart } = {}) {
    if (signal.aborted || !getSettings().enabled) return empty(null, 'unavailable')
    let state = turns.get(sessionId)
    if (!state && recover && sessionQuery && Number.isSafeInteger(expectedTurn) && expectedTurn > 0) {
      if (lastCalls.get(sessionId) === expectedTurn) return empty(expectedTurn, 'already-attempted')
      state = newTurn(sessionId, expectedTurn)
      state.restoring = true
      turns.set(sessionId, state)
    }
    if (!state || (!state.ready && !state.restoring) ||
        (expectedTurn !== undefined && state.turn !== expectedTurn)) return empty(null, 'unavailable')
    if (state.result) {
      stats.cacheHits++
    } else {
      const settings = getSettings()
      const timeout = AbortSignal.timeout(settings.timeoutMs)
      const combined = AbortSignal.any([timeout, state.controller.signal])
      // Stop waiting at the deadline even if the provider ignores its signal.
      const cancelled = new Promise(resolve => {
        combined.addEventListener('abort', () =>
          resolve(empty(state.turn, timeout.aborted ? 'timeout' : 'cancelled')), { once: true })
      })
      const run = async () => {
        const depth = historyDepth(settings)
        const missing = state.history.length + 1 < Math.min(state.turn, depth)
        if (sessionQuery && (state.restoring || missing || (settings.memoryBudget && state.turn > 1 && !state.goal))) {
          try {
            if (!await readConversation(sessionQuery, state, settings, combined)) return empty(state.turn, 'unavailable')
            state.ready = true
          } catch {
            combined.throwIfAborted()
            if (state.restoring) return empty(state.turn, 'unavailable')
            // If history is temporarily inaccessible, live input remains usable.
          }
        }
        combined.throwIfAborted()
        return generate(llm, state, settings, stats, combined)
      }
      state.listeners.add(() => {
        lastCalls.delete(sessionId)
        lastCalls.set(sessionId, state.turn)
        if (lastCalls.size > 256) {
          const oldest = lastCalls.keys().next().value
          lastCalls.delete(oldest)
          if (turns.get(oldest)?.restoring && turns.get(oldest).done) forget(oldest)
        }
      })
      const outcome = Promise.race([run(), cancelled]).catch(() => empty(state.turn, 'provider-error'))
      state.result = outcome.then(result => {
        stats.lastOutcome = result.reason ?? 'suggestion'
        stats.lastCandidates = result.candidates?.length ?? 0
        stats.lastTurns = state.turnCount ?? 0
        stats.lastInputEstimate = state.inputEstimate ?? 0
        state.done = true
        state.listeners.clear()
        if (state.restoring && turns.get(sessionId) === state) {
          // Keep only the result of a cold read. Do not retain old transcripts.
          state.user = state.assistant = state.goal = ''
          state.history = []
          if (!state.ready || !state.started) turns.delete(sessionId)
        }
        return result
      })
    }
    return join(state, signal, onStart)
  }

  return { observe, forget, reset, predict, stats }
}
