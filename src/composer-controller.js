import { DEFAULTS } from './config.js'

// The browser only knows whether it is worth asking. The host independently
// checks the turn outcome, session identity and request budget.
export function emptyDraft(input) {
  return input?.phase === 'plain' && input.draft === '' && !input.claim &&
    !input.attachmentIds?.length && !input.occurrences?.length && !input.queue?.length
}

export function suggestionGesture(event, acceptKey = DEFAULTS.acceptKey, cycleKeys = DEFAULTS.cycleKeys) {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 ||
      event.metaKey || event.shiftKey) return
  const cycle = cycleKeys === 'alt' ? event.altKey && !event.ctrlKey : cycleKeys === 'ctrl' && event.ctrlKey && !event.altKey
  if (cycle && event.key === 'ArrowUp') return 'previous'
  if (cycle && event.key === 'ArrowDown') return 'next'
  if (event.ctrlKey) return
  if (!event.altKey && event.key === 'Escape') return 'dismiss'
  if (event.key === 'Tab' && !event.altKey && acceptKey === 'Tab') return 'accept'
  if (event.key === 'ArrowRight' && acceptKey === (event.altKey ? 'Alt+ArrowRight' : 'ArrowRight')) return 'accept'
}

export function createController({ api, sessionId, cache, read, display, inputActions, setGenerating = () => {} }) {
  let running, activeTurn, attempted = false, armed = false, stopped = false
  let timer, request, offer
  let items = [], index = 0

  function remember(values, selected = 0) {
    items = values ?? []
    index = selected
    if (activeTurn == null) return
    cache.delete(sessionId)
    cache.set(sessionId, { turn: activeTurn, items, index })
    if (cache.size > 32) cache.delete(cache.keys().next().value)
  }

  function clearTimer() {
    clearTimeout(timer)
    timer = undefined
  }

  function hide() {
    if (!offer) return
    offer = null
    display(null)
  }

  function cancel() {
    clearTimer()
    if (request) {
      request.controller.abort()
      setGenerating(false)
    }
    request = undefined
    hide()
  }

  function sync() {
    if (stopped) return
    const settings = api.getSettings()
    const view = read()
    const settled = running === true && view.running === false
    running = view.running
    if (running || !settings?.enabled) {
      armed = false
      cache.delete(sessionId)
      items = []
      activeTurn = undefined
      cancel()
      return
    }
    if (settled) {
      cancel()
      activeTurn = view.turn
      attempted = false
      armed = view.eligible
      items = []
      cache.delete(sessionId)
    } else if (view.turn != null && view.turn !== activeTurn) {
      // The outline can arrive after a live completion. A newly mounted
      // composer may also be looking at a previously completed turn.
      if (activeTurn != null) {
        cancel()
        armed = false
        attempted = false
      }
      activeTurn = view.turn
      const previous = cache.get(sessionId)
      const cached = previous?.turn === activeTurn
      items = cached ? previous.items : []
      index = cached ? previous.index : 0
      if (cached) attempted = true
    }
    if (!view.eligible || (request && request.revision !== view.revision)) {
      cancel()
      return
    }
    const text = items[index]
    if (text && view.engaged) {
      if (offer?.editor !== view.editor || offer?.revision !== view.revision || offer?.text !== text) {
        offer = { editor: view.editor, revision: view.revision, text, codinput: view.codinput, index, total: items.length }
        display(offer)
      }
    } else hide()
    // Only a fresh live completion can prefetch. A deliberate interaction
    // can recover the last turn after a remount or a temporarily busy draft.
    const prefetch = armed && settings.trigger === 'prefetch'
    const intent = view.intent && Number.isSafeInteger(view.turn) && view.turn > 0
    if (attempted || (!prefetch && !intent)) {
      clearTimer()
      return
    }
    if (timer === undefined) timer = setTimeout(predict, settings.delayMs)
  }

  async function predict() {
    // Check the current editor, menu and session again after the delay.
    sync()
    if (timer === undefined || stopped) return
    clearTimer()
    attempted = true
    const controller = new AbortController()
    const before = read()
    const pending = { controller, revision: before.revision }
    request = pending
    try {
      const result = await api.predict(sessionId, controller.signal, activeTurn, {
        recover: !!before.intent,
        onStart() {
          if (request === pending && !controller.signal.aborted) setGenerating(true)
        },
      })
      if (controller.signal.aborted || request !== pending) return
      // Hot reload can miss turn/start while the browser still sees its end.
      // An unserved prefetch did not call the model. Allow one explicit lookup.
      if (result.reason === 'unavailable' && !before.intent && armed) {
        armed = attempted = false
        return
      }
      const view = read()
      if (view.running || !view.eligible || pending.revision !== view.revision ||
          (view.turn != null && result.turn !== view.turn)) return
      activeTurn = result.turn
      remember(result.candidates ?? (result.text ? [result.text] : []))
    } catch {
      // No further automatic attempts for this turn, including on timeout.
    } finally {
      if (request === pending) {
        request = undefined
        setGenerating(false)
        sync()
      }
    }
  }

  function act(gesture) {
    if (!stopped && gesture === 'dismiss' && request) {
      cancel()
      remember(null)
      return true
    }
    if (!offer || stopped || !gesture) return false
    const current = offer
    sync()
    if (current !== offer) return false
    if (gesture === 'previous' || gesture === 'next') {
      if (items.length < 2) return false
      remember(items, (index + (gesture === 'next' ? 1 : -1) + items.length) % items.length)
      sync()
      return true
    }
    if (gesture === 'accept') {
      const span = inputActions.captureInsertion()
      if (span.draftRev !== current.revision || span.start !== 0 || span.end !== 0 ||
          !inputActions.insertText(current.text, span)) return false
      current.editor.focus({ preventScroll: true })
    }
    remember(null)
    hide()
    return true
  }

  return {
    sync,
    act,
    settingsChanged() {
      // The host drops its temporary turn state when preferences change.
      // Retire old candidates without asking the newly selected provider.
      cancel()
      cache.delete(sessionId)
      running = activeTurn = undefined
      items = []
      armed = attempted = false
      sync()
    },
    stop() { stopped = true; cancel() },
  }
}
