import React, { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { acceptKeyLabel } from './config.js'
import { createController, emptyDraft, suggestionGesture } from './composer-controller.js'
import styles from './composer.css'

const placeholderSlot = 'conversation.input.placeholder'
const locale = 'chuanqq-dsh-next-prompt.composer'
const identity = value => value
const lastTurn = outline => outline?.at(-1)?.turn

function Placeholder({ matched }) {
  return <span data-cqq-dnp-placeholder="">{matched}</span>
}

// An alternative editor can render its own placeholder in
// an open shadow root. Its own placeholder is mounted only for an empty doc.
// Style the empty line without changing CodeMirror's document or widget DOM.
function showCodinput(offer) {
  const shadow = offer.editor.getRootNode()
  const style = document.createElement('style')
  style.dataset.dapPlaceholder = ''
  style.textContent = `
    .cm-content .cm-line:has(.cm-placeholder) { position: relative; }
    .cm-content .cm-line .cm-placeholder { visibility: hidden; }
    .cm-content .cm-line:has(.cm-placeholder)::after {
      content: ${JSON.stringify(offer.text)};
      position: absolute; inset: 0 8px auto;
      pointer-events: none; user-select: none;
      overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
      color: color-mix(in srgb, currentColor 50%, transparent);
      font-weight: 400;
    }`
  shadow.append(style)
  return () => style.remove()
}

function menuOpen(card) {
  if (card.querySelector('[aria-haspopup][aria-expanded="true"]')) return true
  const overlay = card.querySelector('[data-composer-overlay]')
  return overlay && Array.from(overlay.children).some(el => el.getBoundingClientRect().height > 0)
}

function currentEditor(card, codinput) {
  if (!codinput) return card.querySelector('[data-composer-input]')
  return card.querySelector('.dci-cm-host')?.shadowRoot?.querySelector('.cm-content')
}

function readyEditor(editor, codinput) {
  if (!editor?.isContentEditable || editor.getAttribute('aria-disabled') === 'true' ||
      editor.hasAttribute('data-composer-composing') || !editor.getClientRects().length) return false
  if (!codinput) return editor.textContent === '' && editor.hasAttribute('aria-labelledby')
  // The host draft may lag the live editor by 500ms, including during IME.
  const placeholder = editor.querySelector('.cm-placeholder')
  return placeholder && editor.textContent === placeholder.textContent
}

function attach({ card, api, sessionId, inputActions, cache, latest, display, setGenerating }) {
  const codinput = card.dataset.composerCard === 'codinput'
  const listeners = new AbortController()
  const options = { capture: true, signal: listeners.signal }
  let hovering = card.matches(':hover')
  let overEditor = false
  let explicitFocus = false
  let composing = false
  let tabTime = -Infinity
  let shadow
  function read() {
    const { session, input, turn } = latest.current
    if (session?.running) explicitFocus = false
    const editor = currentEditor(card, codinput)
    const focused = editor && editor.getRootNode().activeElement === editor
    const eligible = session?.running === false && !session.subagent && !session.removed && !session.blank &&
      !session.pendingSubmissions?.length && !session.promptError && !session.lastAgentError &&
      !document.hidden && !card.closest('[inert], [hidden]') && !composing &&
      emptyDraft(input) && readyEditor(editor, codinput) && !menuOpen(card)
    return {
      running: session?.running, turn, eligible, editor, codinput, revision: input?.draftRev,
      engaged: hovering || focused,
      // A restored browser tab often focuses the editor without user input.
      intent: (hovering && overEditor) || (focused && explicitFocus),
    }
  }
  const controller = createController({ api, sessionId, cache, read, display, inputActions, setGenerating })
  const { sync } = controller
  const observeEditor = new MutationObserver(sync)
  function refresh() {
    if (codinput) {
      const next = card.querySelector('.dci-cm-host')?.shadowRoot
      if (shadow !== next) {
        observeEditor.disconnect()
        shadow = next
        if (shadow) observeEditor.observe(shadow, { childList: true, subtree: true, characterData: true })
      }
    }
    sync()
  }
  const observeCard = new MutationObserver(refresh)
  observeCard.observe(card, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['aria-expanded', 'contenteditable', 'data-composer-composing', 'hidden'],
  })
  function fromEditor(event) {
    return event.composedPath().includes(currentEditor(card, codinput))
  }
  card.addEventListener('pointerenter', () => { hovering = true; sync() }, { signal: listeners.signal })
  card.addEventListener('pointerleave', () => { hovering = overEditor = false; sync() }, { signal: listeners.signal })
  // A card also contains Send and the model picker. Only movement into
  // the actual editing surface counts as intent, including its padding.
  function trackPointer(event) {
    const surface = card.querySelector(codinput ? '.dci-cm-host' : '[data-input-scroll]')
    const inside = !!surface && event.composedPath().includes(surface)
    if (inside !== overEditor) {
      overEditor = inside
      sync()
    }
  }
  card.addEventListener('pointermove', trackPointer, options)
  card.addEventListener('pointerdown', event => {
    trackPointer(event)
    if (fromEditor(event)) { explicitFocus = true; sync() }
  }, options)
  document.addEventListener('keydown', event => {
    if (event.key === 'Tab') tabTime = performance.now()
  }, options)
  card.addEventListener('focusin', event => {
    if (fromEditor(event) && performance.now() - tabTime < 150) explicitFocus = true
    sync()
  }, options)
  card.addEventListener('focusout', event => {
    if (fromEditor(event)) { explicitFocus = false; composing = false }
    queueMicrotask(sync)
  }, options)
  card.addEventListener('compositionstart', event => {
    if (fromEditor(event)) { composing = true; sync() }
  }, options)
  card.addEventListener('compositionend', () => { composing = false; queueMicrotask(sync) }, options)
  card.addEventListener('keydown', event => {
    const settings = api.getSettings()
    const gesture = suggestionGesture(event, settings?.acceptKey, settings?.cycleKeys)
    if (!gesture || !fromEditor(event)) return
    if (gesture !== 'dismiss' && !codinput && !card.querySelector('[data-cqq-dnp-placeholder]')) return
    if (controller.act(gesture)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }, options)
  document.addEventListener('visibilitychange', sync, options)
  const unsubscribe = api.subscribePrediction(controller.settingsChanged)
  refresh()
  return {
    sync,
    act: controller.act,
    stop() {
      listeners.abort()
      unsubscribe()
      observeEditor.disconnect()
      observeCard.disconnect()
      controller.stop()
    },
  }
}

function FullText({ offer, t }) {
  const [expanded, setExpanded] = useState(false)
  function toggle() {
    // Retain the preview while crossing the gap above a hover-only composer.
    if (!expanded) offer.editor.focus({ preventScroll: true })
    setExpanded(value => !value)
  }
  return <>
    <button type="button" className="cqq-dnp-expand" aria-expanded={expanded} onClick={toggle}>
      {t(expanded ? 'collapse' : 'expand')}
    </button>
    {expanded && <span className="cqq-dnp-detail" key={offer.index}>{offer.text}</span>}
  </>
}

function Composer({ ctx, api, cache, sessionId, useSession, useProjection, useInput, inputActions, t }) {
  const anchor = useRef(null)
  const engine = useRef(null)
  const latest = useRef(null)
  const [offer, display] = useState(null)
  const [generating, setGenerating] = useState(false)
  const settings = useSyncExternalStore(api.subscribe, api.getSettings)
  const shortcut = acceptKeyLabel(settings?.acceptKey)
  const cycle = settings?.cycleKeys === 'none' ? '' : settings?.cycleKeys === 'ctrl' ? 'Ctrl' : 'Alt'
  const session = useSession(identity)
  const input = useInput(identity)
  const turn = useProjection('turnOutline', lastTurn)
  useLayoutEffect(() => {
    latest.current = { session, input, turn }
    engine.current?.sync()
  }, [session, input, turn])
  useLayoutEffect(() => {
    const card = anchor.current.closest('[data-composer-card]')
    if (!card || !inputActions?.insertText || !inputActions.captureInsertion) return
    engine.current = attach({ card, sessionId, inputActions, api, cache, latest, display, setGenerating })
    return () => { engine.current.stop(); engine.current = null }
  }, [sessionId, inputActions, api, cache])
  useLayoutEffect(() => {
    if (!offer) return
    if (offer.codinput) return showCodinput(offer)
    // Register an immutable snapshot only while shown. No mutable lookups in
    // the chain selector, and the native fallback returns on disposal.
    return ctx.slots.inject(placeholderSlot, () => ctx.slots.register({
      name: placeholderSlot, id: 'chuanqq-dsh-next-prompt', priority: 0,
      select: owner => owner.sessionId === sessionId ? offer.text : null,
    }, Placeholder))
  }, [offer, ctx, sessionId])
  const label = t?.('accept') ?? '采纳'
  return <>
    <span hidden ref={anchor} data-cqq-dnp-anchor="" />
    {(offer || generating) && <style>{styles}</style>}
    {generating && !offer && <span className="cqq-dnp-generating" role="status" aria-live="polite">
      <span aria-hidden="true" className="cqq-dnp-spinner" />
      {t?.('generating') ?? '正在生成提示词…'}
    </span>}
    {offer && <span className="cqq-dnp-actions-bar" onMouseDown={event => event.preventDefault()}>
      {offer.total > 1 && <span className="cqq-dnp-cycle">
        <button type="button" aria-label={t('previous')} title={t('previous') + (cycle ? ' · ' + cycle + ' + ↑' : '')}
          onClick={() => engine.current?.act('previous')}>‹</button>
        <span aria-live="polite">{offer.index + 1}/{offer.total}</span>
        <button type="button" aria-label={t('next')} title={t('next') + (cycle ? ' · ' + cycle + ' + ↓' : '')}
          onClick={() => engine.current?.act('next')}>›</button>
      </span>}
      {offer.text.length > 36 && <FullText offer={offer} t={t} />}
      <button type="button" className="cqq-dnp-accept" title={offer.text}
        aria-label={label + ' · ' + offer.text}
        onClick={() => engine.current?.act('accept')}>
        {label}{shortcut && <kbd>{shortcut}</kbd>}
      </button>
    </span>}
  </>
}

export function registerComposer(ctx, api) {
  const cache = new Map()
  ctx.effect(() => ctx.locale.register(locale, {
    zh: { accept: '采纳', generating: '正在生成提示词…', previous: '上一条建议', next: '下一条建议', expand: '全文', collapse: '收起' },
    en: { accept: 'Accept', generating: 'Generating suggestion…', previous: 'Previous suggestion', next: 'Next suggestion', expand: 'More', collapse: 'Less' },
  }), 'chuanqq-dsh-next-prompt: composer labels')
  ctx.effect(() => api.subscribePrediction(() => cache.clear()), 'chuanqq-dsh-next-prompt: expire cached suggestions')
  function Entry(props) {
    if (!props.sessionId || !props.useSession || !props.useInput || !props.useProjection) return null
    return <Composer key={props.sessionId} {...props} api={api} ctx={ctx} cache={cache} />
  }
  const name = 'conversation.input.right'
  ctx.slots.inject(name, () => ctx.slots.register({ name, id: 'chuanqq-dsh-next-prompt', order: -20, locale }, Entry))
}
