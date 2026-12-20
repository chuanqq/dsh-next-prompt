window.__ModuleLoader__.load({ id: "@supaaa/dsh-next-prompt", factory(require) { const module = { exports: {} };
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client.js
var client_exports = {};
__export(client_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(client_exports);

// src/config.js
var PRESETS = Object.freeze({
  economy: {
    contextBudget: 2048,
    historyTurns: 2,
    candidates: 1,
    maxOutputTokens: 256,
    maxChars: 240,
    thinking: false,
    effort: "low",
    timeoutMs: 6e3,
    styleSamples: 3,
    style: "off",
    memoryBudget: 256,
    ranking: "model",
    filter: "smart"
  },
  balanced: {
    contextBudget: 8192,
    historyTurns: 5,
    candidates: 3,
    maxOutputTokens: 768,
    maxChars: 600,
    thinking: true,
    effort: "low",
    timeoutMs: 12e3,
    styleSamples: 10,
    style: "normal",
    memoryBudget: 768,
    ranking: "smart",
    filter: "smart"
  },
  quality: {
    contextBudget: 16384,
    historyTurns: 10,
    candidates: 3,
    maxOutputTokens: 2048,
    maxChars: 1200,
    thinking: true,
    effort: "high",
    timeoutMs: 25e3,
    styleSamples: 20,
    style: "strong",
    memoryBudget: 1600,
    ranking: "smart",
    filter: "smart"
  }
});
var PROFILE_KEYS = Object.keys(PRESETS.quality);
var LENGTH_PREFERENCES = Object.freeze(["detailed", "auto", "concise"]);
var DEFAULTS = Object.freeze({
  enabled: true,
  acceptKey: "Tab",
  provider: "",
  model: "",
  preset: "quality",
  customProfile: null,
  ...PRESETS.quality,
  lengthPreference: "detailed",
  guidance: "",
  cycleKeys: "alt",
  trigger: "prefetch",
  delayMs: 350
});
var ACCEPT_KEYS = Object.freeze(["Tab", "ArrowRight", "Alt+ArrowRight", "none"]);
function acceptKeyLabel(key) {
  if (key === "ArrowRight") return "→";
  if (key === "Alt+ArrowRight") return "Alt + →";
  return key === "none" ? "" : "Tab";
}
function predictionSettingsChanged(previous, next) {
  return !previous || !next || Object.keys(DEFAULTS).some((key) => !["acceptKey", "cycleKeys", "preset", "customProfile"].includes(key) && previous[key] !== next[key]);
}
var LIMITS = Object.freeze({
  contextBudget: [256, 32768],
  historyTurns: [1, 20],
  memoryBudget: [0, 4096],
  styleSamples: [1, 20],
  candidates: [1, 5],
  maxOutputTokens: [16, 8192],
  maxChars: [16, 2e3],
  delayMs: [0, 5e3],
  timeoutMs: [1e3, 6e4]
});
var API_PATH = "/api/chuanqq-dsh-next-prompt";

// src/composer.jsx
var import_react = __toESM(require("react"), 1);

// src/composer-controller.js
function emptyDraft(input) {
  return input?.phase === "plain" && input.draft === "" && !input.claim && !input.attachmentIds?.length && !input.occurrences?.length && !input.queue?.length;
}
function suggestionGesture(event, acceptKey = DEFAULTS.acceptKey, cycleKeys = DEFAULTS.cycleKeys) {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 || event.metaKey || event.shiftKey) return;
  const cycle = cycleKeys === "alt" ? event.altKey && !event.ctrlKey : cycleKeys === "ctrl" && event.ctrlKey && !event.altKey;
  if (cycle && event.key === "ArrowUp") return "previous";
  if (cycle && event.key === "ArrowDown") return "next";
  if (event.ctrlKey) return;
  if (!event.altKey && event.key === "Escape") return "dismiss";
  if (event.key === "Tab" && !event.altKey && acceptKey === "Tab") return "accept";
  if (event.key === "ArrowRight" && acceptKey === (event.altKey ? "Alt+ArrowRight" : "ArrowRight")) return "accept";
}
function createController({ api, sessionId, cache, read, display, inputActions, setGenerating = () => {
} }) {
  let running, activeTurn, attempted = false, armed = false, stopped = false;
  let timer, request, offer;
  let items = [], index = 0;
  function remember(values, selected = 0) {
    items = values ?? [];
    index = selected;
    if (activeTurn == null) return;
    cache.delete(sessionId);
    cache.set(sessionId, { turn: activeTurn, items, index });
    if (cache.size > 32) cache.delete(cache.keys().next().value);
  }
  function clearTimer() {
    clearTimeout(timer);
    timer = void 0;
  }
  function hide() {
    if (!offer) return;
    offer = null;
    display(null);
  }
  function cancel() {
    clearTimer();
    if (request) {
      request.controller.abort();
      setGenerating(false);
    }
    request = void 0;
    hide();
  }
  function sync() {
    if (stopped) return;
    const settings = api.getSettings();
    const view = read();
    const settled = running === true && view.running === false;
    running = view.running;
    if (running || !settings?.enabled) {
      armed = false;
      cache.delete(sessionId);
      items = [];
      activeTurn = void 0;
      cancel();
      return;
    }
    if (settled) {
      cancel();
      activeTurn = view.turn;
      attempted = false;
      armed = view.eligible;
      items = [];
      cache.delete(sessionId);
    } else if (view.turn != null && view.turn !== activeTurn) {
      if (activeTurn != null) {
        cancel();
        armed = false;
        attempted = false;
      }
      activeTurn = view.turn;
      const previous = cache.get(sessionId);
      const cached = previous?.turn === activeTurn;
      items = cached ? previous.items : [];
      index = cached ? previous.index : 0;
      if (cached) attempted = true;
    }
    if (!view.eligible || request && request.revision !== view.revision) {
      cancel();
      return;
    }
    const text = items[index];
    if (text && view.engaged) {
      if (offer?.editor !== view.editor || offer?.revision !== view.revision || offer?.text !== text) {
        offer = { editor: view.editor, revision: view.revision, text, codinput: view.codinput, index, total: items.length };
        display(offer);
      }
    } else hide();
    const prefetch = armed && settings.trigger === "prefetch";
    const intent = view.intent && Number.isSafeInteger(view.turn) && view.turn > 0;
    if (attempted || !prefetch && !intent) {
      clearTimer();
      return;
    }
    if (timer === void 0) timer = setTimeout(predict, settings.delayMs);
  }
  async function predict() {
    sync();
    if (timer === void 0 || stopped) return;
    clearTimer();
    attempted = true;
    const controller = new AbortController();
    const before = read();
    const pending = { controller, revision: before.revision };
    request = pending;
    try {
      const result = await api.predict(sessionId, controller.signal, activeTurn, {
        recover: !!before.intent,
        onStart() {
          if (request === pending && !controller.signal.aborted) setGenerating(true);
        }
      });
      if (controller.signal.aborted || request !== pending) return;
      if (result.reason === "unavailable" && !before.intent && armed) {
        armed = attempted = false;
        return;
      }
      const view = read();
      if (view.running || !view.eligible || pending.revision !== view.revision || view.turn != null && result.turn !== view.turn) return;
      activeTurn = result.turn;
      remember(result.candidates ?? (result.text ? [result.text] : []));
    } catch {
    } finally {
      if (request === pending) {
        request = void 0;
        setGenerating(false);
        sync();
      }
    }
  }
  function act(gesture) {
    if (!stopped && gesture === "dismiss" && request) {
      cancel();
      remember(null);
      return true;
    }
    if (!offer || stopped || !gesture) return false;
    const current = offer;
    sync();
    if (current !== offer) return false;
    if (gesture === "previous" || gesture === "next") {
      if (items.length < 2) return false;
      remember(items, (index + (gesture === "next" ? 1 : -1) + items.length) % items.length);
      sync();
      return true;
    }
    if (gesture === "accept") {
      const span = inputActions.captureInsertion();
      if (span.draftRev !== current.revision || span.start !== 0 || span.end !== 0 || !inputActions.insertText(current.text, span)) return false;
      current.editor.focus({ preventScroll: true });
    }
    remember(null);
    hide();
    return true;
  }
  return {
    sync,
    act,
    settingsChanged() {
      cancel();
      cache.delete(sessionId);
      running = activeTurn = void 0;
      items = [];
      armed = attempted = false;
      sync();
    },
    stop() {
      stopped = true;
      cancel();
    }
  };
}

// src/composer.css
var composer_default = '[data-composer-placeholder] [data-cqq-dnp-placeholder] {\n  display: block;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  overflow: hidden;\n  color: color-mix(in srgb, var(--dsw-alias-label-primary, CanvasText) 50%, transparent);\n  font-weight: 400;\n}\n.cqq-dnp-actions-bar, .cqq-dnp-cycle {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  white-space: nowrap;\n  font-size: 12px;\n  color: var(--dsw-alias-label-secondary, GrayText);\n  font-variant-numeric: tabular-nums;\n}\n.cqq-dnp-cycle button, .cqq-dnp-expand {\n  display: grid;\n  place-items: center;\n  cursor: pointer;\n  width: 23px;\n  height: 26px;\n  padding: 0;\n  color: inherit;\n  background: transparent;\n  font: 20px/1 system-ui;\n  border: 0;\n  border-radius: 7px;\n}\n.cqq-dnp-expand {\n  padding: 0 5px;\n  width: auto;\n  font: inherit;\n}\n.cqq-dnp-cycle button:hover, .cqq-dnp-expand:hover, .cqq-dnp-expand[aria-expanded="true"] {\n  background: color-mix(in srgb, currentColor 9%, transparent);\n  color: var(--dsw-alias-state-business-primary, Highlight);\n}\n.cqq-dnp-detail {\n  /* Anchor to the composer card, above the draft, even when its tools wrap. */\n  position: absolute;\n  bottom: calc(100% + 8px);\n  right: 0;\n  box-sizing: border-box;\n  width: 100%;\n  max-height: min(40vh, 300px);\n  overflow-y: auto;\n  overscroll-behavior: contain;\n  text-align: start;\n  padding: 12px 16px;\n  background: var(--dsw-alias-bg-layer-2, Canvas);\n  color: var(--dsw-alias-label-primary, CanvasText);\n  border: 1px solid color-mix(in srgb, currentColor 12%, transparent);\n  border-radius: 16px;\n  box-shadow: 0 3px 18px #0001;\n  white-space: normal;\n  font: 13px/1.6 system-ui;\n  overflow-wrap: anywhere;\n  z-index: 10;\n}\n.cqq-dnp-generating {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  min-height: 26px;\n  color: var(--dsw-alias-label-secondary, GrayText);\n  font-size: 12px;\n  white-space: nowrap;\n  pointer-events: none;\n  user-select: none;\n}\n.cqq-dnp-spinner {\n  width: 11px;\n  height: 11px;\n  border: 1.5px solid color-mix(in srgb, currentColor 22%, transparent);\n  border-top-color: currentColor;\n  border-radius: 50%;\n  animation: cqq-dnp-spin .9s linear infinite;\n}\n@keyframes cqq-dnp-spin { to { transform: rotate(360deg); } }\n@media (prefers-reduced-motion: reduce) {\n  .cqq-dnp-spinner { animation: none; }\n}\n.cqq-dnp-accept {\n  box-sizing: border-box;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 5px;\n  padding: 0 7px;\n  min-height: 26px;\n  border: 1px solid var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 14%, transparent));\n  border-radius: 8px;\n  font: inherit;\n  font-size: 12px;\n  line-height: 1;\n  white-space: nowrap;\n  cursor: pointer;\n  background: transparent;\n  color: var(--dsw-alias-label-secondary, inherit);\n}\n.cqq-dnp-accept:hover, .cqq-dnp-accept:focus-visible {\n  color: var(--dsw-alias-state-business-primary, inherit);\n  background: color-mix(in srgb, currentColor 7%, transparent);\n}\n.cqq-dnp-accept kbd {\n  font: inherit;\n  font-size: 11px;\n  color: var(--dsw-alias-label-tertiary, inherit);\n}\n@media (pointer: coarse), (max-width: 550px) {\n  .cqq-dnp-accept kbd { display: none; }\n}\n';

// src/composer.jsx
var placeholderSlot = "conversation.input.placeholder";
var locale = "chuanqq-dsh-next-prompt.composer";
var identity = (value) => value;
var lastTurn = (outline) => outline?.at(-1)?.turn;
function Placeholder({ matched }) {
  return /* @__PURE__ */ import_react.default.createElement("span", { "data-cqq-dnp-placeholder": "" }, matched);
}
function showCodinput(offer) {
  const shadow = offer.editor.getRootNode();
  const style = document.createElement("style");
  style.dataset.dapPlaceholder = "";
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
    }`;
  shadow.append(style);
  return () => style.remove();
}
function menuOpen(card) {
  if (card.querySelector('[aria-haspopup][aria-expanded="true"]')) return true;
  const overlay = card.querySelector("[data-composer-overlay]");
  return overlay && Array.from(overlay.children).some((el) => el.getBoundingClientRect().height > 0);
}
function currentEditor(card, codinput) {
  if (!codinput) return card.querySelector("[data-composer-input]");
  return card.querySelector(".dci-cm-host")?.shadowRoot?.querySelector(".cm-content");
}
function readyEditor(editor, codinput) {
  if (!editor?.isContentEditable || editor.getAttribute("aria-disabled") === "true" || editor.hasAttribute("data-composer-composing") || !editor.getClientRects().length) return false;
  if (!codinput) return editor.textContent === "" && editor.hasAttribute("aria-labelledby");
  const placeholder = editor.querySelector(".cm-placeholder");
  return placeholder && editor.textContent === placeholder.textContent;
}
function attach({ card, api, sessionId, inputActions, cache, latest, display, setGenerating }) {
  const codinput = card.dataset.composerCard === "codinput";
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  let hovering = card.matches(":hover");
  let overEditor = false;
  let explicitFocus = false;
  let composing = false;
  let tabTime = -Infinity;
  let shadow;
  function read() {
    const { session, input, turn } = latest.current;
    if (session?.running) explicitFocus = false;
    const editor = currentEditor(card, codinput);
    const focused = editor && editor.getRootNode().activeElement === editor;
    const eligible = session?.running === false && !session.subagent && !session.removed && !session.blank && !session.pendingSubmissions?.length && !session.promptError && !session.lastAgentError && !document.hidden && !card.closest("[inert], [hidden]") && !composing && emptyDraft(input) && readyEditor(editor, codinput) && !menuOpen(card);
    return {
      running: session?.running,
      turn,
      eligible,
      editor,
      codinput,
      revision: input?.draftRev,
      engaged: hovering || focused,
      // A restored browser tab often focuses the editor without user input.
      intent: hovering && overEditor || focused && explicitFocus
    };
  }
  const controller = createController({ api, sessionId, cache, read, display, inputActions, setGenerating });
  const { sync } = controller;
  const observeEditor = new MutationObserver(sync);
  function refresh() {
    if (codinput) {
      const next = card.querySelector(".dci-cm-host")?.shadowRoot;
      if (shadow !== next) {
        observeEditor.disconnect();
        shadow = next;
        if (shadow) observeEditor.observe(shadow, { childList: true, subtree: true, characterData: true });
      }
    }
    sync();
  }
  const observeCard = new MutationObserver(refresh);
  observeCard.observe(card, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-expanded", "contenteditable", "data-composer-composing", "hidden"]
  });
  function fromEditor(event) {
    return event.composedPath().includes(currentEditor(card, codinput));
  }
  card.addEventListener("pointerenter", () => {
    hovering = true;
    sync();
  }, { signal: listeners.signal });
  card.addEventListener("pointerleave", () => {
    hovering = overEditor = false;
    sync();
  }, { signal: listeners.signal });
  function trackPointer(event) {
    const surface = card.querySelector(codinput ? ".dci-cm-host" : "[data-input-scroll]");
    const inside = !!surface && event.composedPath().includes(surface);
    if (inside !== overEditor) {
      overEditor = inside;
      sync();
    }
  }
  card.addEventListener("pointermove", trackPointer, options);
  card.addEventListener("pointerdown", (event) => {
    trackPointer(event);
    if (fromEditor(event)) {
      explicitFocus = true;
      sync();
    }
  }, options);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Tab") tabTime = performance.now();
  }, options);
  card.addEventListener("focusin", (event) => {
    if (fromEditor(event) && performance.now() - tabTime < 150) explicitFocus = true;
    sync();
  }, options);
  card.addEventListener("focusout", (event) => {
    if (fromEditor(event)) {
      explicitFocus = false;
      composing = false;
    }
    queueMicrotask(sync);
  }, options);
  card.addEventListener("compositionstart", (event) => {
    if (fromEditor(event)) {
      composing = true;
      sync();
    }
  }, options);
  card.addEventListener("compositionend", () => {
    composing = false;
    queueMicrotask(sync);
  }, options);
  card.addEventListener("keydown", (event) => {
    const settings = api.getSettings();
    const gesture = suggestionGesture(event, settings?.acceptKey, settings?.cycleKeys);
    if (!gesture || !fromEditor(event)) return;
    if (gesture !== "dismiss" && !codinput && !card.querySelector("[data-cqq-dnp-placeholder]")) return;
    if (controller.act(gesture)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, options);
  document.addEventListener("visibilitychange", sync, options);
  const unsubscribe = api.subscribePrediction(controller.settingsChanged);
  refresh();
  return {
    sync,
    act: controller.act,
    stop() {
      listeners.abort();
      unsubscribe();
      observeEditor.disconnect();
      observeCard.disconnect();
      controller.stop();
    }
  };
}
function FullText({ offer, t }) {
  const [expanded, setExpanded] = (0, import_react.useState)(false);
  function toggle() {
    if (!expanded) offer.editor.focus({ preventScroll: true });
    setExpanded((value) => !value);
  }
  return /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "cqq-dnp-expand", "aria-expanded": expanded, onClick: toggle }, t(expanded ? "collapse" : "expand")), expanded && /* @__PURE__ */ import_react.default.createElement("span", { className: "cqq-dnp-detail", key: offer.index }, offer.text));
}
function Composer({ ctx, api, cache, sessionId, useSession, useProjection, useInput, inputActions, t }) {
  const anchor = (0, import_react.useRef)(null);
  const engine = (0, import_react.useRef)(null);
  const latest = (0, import_react.useRef)(null);
  const [offer, display] = (0, import_react.useState)(null);
  const [generating, setGenerating] = (0, import_react.useState)(false);
  const settings = (0, import_react.useSyncExternalStore)(api.subscribe, api.getSettings);
  const shortcut = acceptKeyLabel(settings?.acceptKey);
  const cycle = settings?.cycleKeys === "none" ? "" : settings?.cycleKeys === "ctrl" ? "Ctrl" : "Alt";
  const session = useSession(identity);
  const input = useInput(identity);
  const turn = useProjection("turnOutline", lastTurn);
  (0, import_react.useLayoutEffect)(() => {
    latest.current = { session, input, turn };
    engine.current?.sync();
  }, [session, input, turn]);
  (0, import_react.useLayoutEffect)(() => {
    const card = anchor.current.closest("[data-composer-card]");
    if (!card || !inputActions?.insertText || !inputActions.captureInsertion) return;
    engine.current = attach({ card, sessionId, inputActions, api, cache, latest, display, setGenerating });
    return () => {
      engine.current.stop();
      engine.current = null;
    };
  }, [sessionId, inputActions, api, cache]);
  (0, import_react.useLayoutEffect)(() => {
    if (!offer) return;
    if (offer.codinput) return showCodinput(offer);
    return ctx.slots.inject(placeholderSlot, () => ctx.slots.register({
      name: placeholderSlot,
      id: "chuanqq-dsh-next-prompt",
      priority: 0,
      select: (owner) => owner.sessionId === sessionId ? offer.text : null
    }, Placeholder));
  }, [offer, ctx, sessionId]);
  const label = t?.("accept") ?? "采纳";
  return /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, /* @__PURE__ */ import_react.default.createElement("span", { hidden: true, ref: anchor, "data-cqq-dnp-anchor": "" }), (offer || generating) && /* @__PURE__ */ import_react.default.createElement("style", null, composer_default), generating && !offer && /* @__PURE__ */ import_react.default.createElement("span", { className: "cqq-dnp-generating", role: "status", "aria-live": "polite" }, /* @__PURE__ */ import_react.default.createElement("span", { "aria-hidden": "true", className: "cqq-dnp-spinner" }), t?.("generating") ?? "正在生成提示词…"), offer && /* @__PURE__ */ import_react.default.createElement("span", { className: "cqq-dnp-actions-bar", onMouseDown: (event) => event.preventDefault() }, offer.total > 1 && /* @__PURE__ */ import_react.default.createElement("span", { className: "cqq-dnp-cycle" }, /* @__PURE__ */ import_react.default.createElement(
    "button",
    {
      type: "button",
      "aria-label": t("previous"),
      title: t("previous") + (cycle ? " · " + cycle + " + ↑" : ""),
      onClick: () => engine.current?.act("previous")
    },
    "‹"
  ), /* @__PURE__ */ import_react.default.createElement("span", { "aria-live": "polite" }, offer.index + 1, "/", offer.total), /* @__PURE__ */ import_react.default.createElement(
    "button",
    {
      type: "button",
      "aria-label": t("next"),
      title: t("next") + (cycle ? " · " + cycle + " + ↓" : ""),
      onClick: () => engine.current?.act("next")
    },
    "›"
  )), offer.text.length > 36 && /* @__PURE__ */ import_react.default.createElement(FullText, { offer, t }), /* @__PURE__ */ import_react.default.createElement(
    "button",
    {
      type: "button",
      className: "cqq-dnp-accept",
      title: offer.text,
      "aria-label": label + " · " + offer.text,
      onClick: () => engine.current?.act("accept")
    },
    label,
    shortcut && /* @__PURE__ */ import_react.default.createElement("kbd", null, shortcut)
  )));
}
function registerComposer(ctx, api) {
  const cache = /* @__PURE__ */ new Map();
  ctx.effect(() => ctx.locale.register(locale, {
    zh: { accept: "采纳", generating: "正在生成提示词…", previous: "上一条建议", next: "下一条建议", expand: "全文", collapse: "收起" },
    en: { accept: "Accept", generating: "Generating suggestion…", previous: "Previous suggestion", next: "Next suggestion", expand: "More", collapse: "Less" }
  }), "chuanqq-dsh-next-prompt: composer labels");
  ctx.effect(() => api.subscribePrediction(() => cache.clear()), "chuanqq-dsh-next-prompt: expire cached suggestions");
  function Entry(props) {
    if (!props.sessionId || !props.useSession || !props.useInput || !props.useProjection) return null;
    return /* @__PURE__ */ import_react.default.createElement(Composer, { key: props.sessionId, ...props, api, ctx, cache });
  }
  const name = "conversation.input.right";
  ctx.slots.inject(name, () => ctx.slots.register({ name, id: "chuanqq-dsh-next-prompt", order: -20, locale }, Entry));
}

// src/settings.jsx
var import_react2 = __toESM(require("react"), 1);

// src/settings-model.js
function editSettings(draft, patch) {
  if (patch.preset) {
    if (patch.preset === "custom") return { ...draft.customProfile, ...patch };
    return { ...PRESETS[patch.preset], ...patch };
  }
  if (!PROFILE_KEYS.some((key) => key in patch && patch[key] !== draft[key])) return patch;
  const edited = { ...draft, ...patch };
  const customProfile = Object.fromEntries(PROFILE_KEYS.map((k) => [k, edited[k]]));
  const valid = PROFILE_KEYS.every((k) => !(k in LIMITS) || validNumber(k, edited[k]));
  return { ...patch, preset: "custom", ...valid ? { customProfile } : {} };
}
var routeId = ({ provider, model }) => model ? JSON.stringify([provider, model]) : "";
var isOff = (effort) => effort === "off" || effort === "none";
function capabilities(models, draft) {
  const key = routeId(draft);
  const selected = key && models.find((item) => routeId(item) === key);
  const levels = key ? selected?.efforts ?? [] : models.flatMap((item) => item.efforts);
  const choices = [...new Set(levels.filter((level) => !isOff(level)))];
  return {
    missing: !!key && !selected,
    choices,
    effort: choices.includes(draft.effort) ? draft.effort : choices[0],
    canDisable: levels.some(isOff)
  };
}
function chooseRoute(models, draft, value) {
  const route = models.find((item) => routeId(item) === value);
  if (value && !route) return {};
  const patch = { provider: route?.provider ?? "", model: route?.model ?? "" };
  const { effort } = capabilities(models, { ...draft, ...patch });
  if (!effort) patch.thinking = false;
  else if (effort !== draft.effort) patch.effort = effort;
  return patch;
}
function validNumber(field, value) {
  const [min, max] = LIMITS[field];
  return Number.isInteger(value) && value >= min && value <= max;
}

// src/settings.css
var settings_default = `.cqq-dnp-settings {
  --cqq-dnp-ink: var(--dsw-alias-label-primary, CanvasText);
  --cqq-dnp-muted: var(--dsw-alias-label-secondary, GrayText);
  --cqq-dnp-line: var(--dsw-alias-settings-card-stroke, color-mix(in srgb, currentColor 18%, transparent));
  --cqq-dnp-accent: var(--dsw-alias-state-business-primary, Highlight);
  container: cqq-dnp-settings / inline-size;
  display: grid;
  width: 100%;
  min-width: 0;
  gap: 14px;
  color: var(--cqq-dnp-ink);
  font: 14px/1.5 var(--dsw-font-family, system-ui, sans-serif);
}

.cqq-dnp-settings *,
.cqq-dnp-settings *::after {
  box-sizing: border-box;
  min-width: 0;
}

.cqq-dnp-settings h2 {
  margin: 8px 0 2px;
  font-size: 18px;
  font-weight: 500;
}

.cqq-dnp-settings fieldset {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  border: none;
}

.cqq-dnp-settings .cqq-dnp-group {
  display: grid;
  gap: 8px;
  padding: 14px 16px;
  border: 1px solid var(--cqq-dnp-line);
  border-radius: var(--dsw-radius-lg, 16px);
  background: var(--dsw-alias-settings-card-fill, Canvas);
}

.cqq-dnp-settings :is(p, small, .cqq-dnp-usage, .cqq-dnp-actions > span) {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--cqq-dnp-muted);
  overflow-wrap: anywhere;
}

.cqq-dnp-settings p:empty { display: none; }
.cqq-dnp-settings p + .cqq-dnp-grid { margin-top: 6px; }
.cqq-dnp-settings .cqq-dnp-error { color: var(--dsw-alias-state-error-primary, #c44); }

.cqq-dnp-settings .cqq-dnp-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: start;
  gap: 12px;
}

.cqq-dnp-settings .cqq-dnp-reasoning {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: center;
  gap: 24px;
}

.cqq-dnp-settings label {
  display: grid;
  gap: 6px;
}

.cqq-dnp-settings :is(.cqq-dnp-toggle, .cqq-dnp-line, .cqq-dnp-actions, .cqq-dnp-usage) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cqq-dnp-settings :is(.cqq-dnp-usage, .cqq-dnp-actions) {
  flex-wrap: wrap;
  justify-content: flex-start;
  gap: 6px 12px;
  font-variant-numeric: tabular-nums;
}

.cqq-dnp-settings .cqq-dnp-usage b { font-weight: 500; color: var(--cqq-dnp-ink); }
.cqq-dnp-settings .cqq-dnp-last-outcome { flex-basis: 100%; }
.cqq-dnp-settings .cqq-dnp-actions > span { flex: 1 1 96px; }

.cqq-dnp-settings :is(button, select, input, textarea) {
  margin: 0;
  border: 1px solid var(--cqq-dnp-line);
  border-radius: var(--dsw-radius-sm, 8px);
  padding: 6px 10px;
  background: var(--dsw-alias-bg-layer-2, Canvas);
  color: inherit;
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  min-height: 34px;
}

.cqq-dnp-settings :is(select, input[type="number"]) {
  width: 100%;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
}

.cqq-dnp-settings .cqq-dnp-line select { width: 54%; }
.cqq-dnp-settings input[aria-invalid="true"] { border-color: var(--dsw-alias-state-error-primary, #c44); }
.cqq-dnp-settings :is(button, select, .cqq-dnp-toggle) { cursor: pointer; }
.cqq-dnp-settings :is(button, select, input):disabled { opacity: .56; cursor: default; }
.cqq-dnp-settings :is(button, select, input):focus-visible { outline: 2px solid var(--cqq-dnp-accent); outline-offset: 2px; }

.cqq-dnp-settings .cqq-dnp-toggle input {
  appearance: none;
  flex: none;
  width: 36px;
  min-height: 0;
  height: 21px;
  padding: 3px;
  border: none;
  border-radius: 20px;
  background: var(--dsw-alias-label-caption, GrayText);
  cursor: pointer;
}

.cqq-dnp-settings .cqq-dnp-toggle input::after {
  content: '';
  display: block;
  width: 15px;
  height: 15px;
  border-radius: 100%;
  background: var(--dsw-alias-label-on-color, white);
}

.cqq-dnp-settings .cqq-dnp-toggle input:checked { background: var(--cqq-dnp-accent); }
.cqq-dnp-settings .cqq-dnp-toggle input:checked::after { transform: translateX(15px); }
.cqq-dnp-settings .cqq-dnp-refresh { color: var(--cqq-dnp-accent); padding: 2px 4px; min-height: 24px; border: none; background: none; }
.cqq-dnp-settings button[type="submit"] {
  border-color: transparent;
  color: var(--dsw-alias-label-primary-foreground, Canvas);
  background: var(--dsw-alias-button-primary-fill, CanvasText);
}

@media (hover: hover) {
  .cqq-dnp-settings button:enabled:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .cqq-dnp-settings button[type="submit"]:enabled:hover { background: var(--dsw-alias-button-primary-hover, CanvasText); }
}

.cqq-dnp-settings textarea { width: 100%; resize: vertical; }
.cqq-dnp-presets, .cqq-dnp-count {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}
.cqq-dnp-count {
  width: min(68%, 310px);
  grid-template-columns: repeat(5, minmax(0, 1fr));
  font-variant-numeric: tabular-nums;
}
.cqq-dnp-settings :is(.cqq-dnp-presets, .cqq-dnp-count) button { padding-inline: 4px; }
.cqq-dnp-settings .cqq-dnp-summary {
  text-align: center;
  color: var(--cqq-dnp-ink);
  font-variant-numeric: tabular-nums;
}
.cqq-dnp-settings :is(.cqq-dnp-presets, .cqq-dnp-count) button[aria-pressed="true"] {
  color: var(--cqq-dnp-accent);
  border-color: var(--cqq-dnp-accent);
  background: color-mix(in srgb, var(--cqq-dnp-accent) 9%, transparent);
  font-weight: 600;
}
.cqq-dnp-settings .cqq-dnp-actions {
  position: sticky;
  z-index: 1;
  bottom: 0;
  box-shadow: 0 24px 0 var(--dsw-alias-bg-layer-2, Canvas);
  background: var(--dsw-alias-bg-layer-2, Canvas);
  border-top: 1px solid var(--cqq-dnp-line);
  padding: 10px 0;
}
@container cqq-dnp-settings (max-width: 340px) {
  .cqq-dnp-presets { grid-template-columns: repeat(2, 1fr); }
}

@media (pointer: coarse) {
  .cqq-dnp-settings :is(input[type="number"], select) { font-size: 16px; }
  .cqq-dnp-settings :is(.cqq-dnp-toggle, select, input[type="number"], button) { min-height: 42px; }
}

@container cqq-dnp-settings (max-width: 456px) {
  .cqq-dnp-settings .cqq-dnp-grid { grid-template-columns: 1fr; gap: 8px; }
  .cqq-dnp-settings .cqq-dnp-grid label:not(.cqq-dnp-toggle) { grid-template-columns: 1fr 48%; align-items: center; }
  .cqq-dnp-settings .cqq-dnp-grid .cqq-dnp-line { display: grid; }
  .cqq-dnp-settings .cqq-dnp-grid .cqq-dnp-line select { width: 100%; }
  .cqq-dnp-settings .cqq-dnp-grid .cqq-dnp-error { grid-column: 1 / -1; }
  .cqq-dnp-settings .cqq-dnp-actions > span { flex-basis: 100%; }
}
`;

// src/settings.jsx
var PACKAGE = "@supaaa/dsh-next-prompt";
var NS = PACKAGE + ".settings";
var zh = {
  preset: "预测档位",
  quality: "高质量",
  balanced: "均衡",
  economy: "经济",
  custom: "自定义",
  summary: "{turns} 轮对话 · 最多 {count} 条 · 输入 {input} / 输出 {output} tokens",
  presetHint: "修改档位参数会自动转为自定义。切换档位保留模型和快捷键。更多上下文与思考可能增加费用和等待时间。",
  historyTurns: "对话轮数",
  candidates: "候选数量",
  memoryBudget: "目标与约束预算",
  lengthPreference: "长度偏好",
  detailed: "偏详细",
  auto: "自动",
  concise: "偏简短",
  detailedHint: "优先写清背景、具体诉求和关键条件。简单追问可以短一些，复杂任务可用多句话。",
  autoHint: "由模型根据当前任务和对话习惯决定篇幅。",
  conciseHint: "尽量简短，同时保留影响下一步的关键条件。",
  style: "会话语气",
  styleSamples: "风格采样条数",
  normal: "适度模仿",
  strong: "增强模仿",
  styleHint: "只分析本会话用户消息的常用开头、句长与标点，不跨会话存储。目标与约束预算计入总预算，设为 0 可关闭额外提取。",
  ranking: "候选排序",
  smartRank: "结合上下文重排",
  modelRank: "模型原始顺序",
  filter: "候选过滤",
  smartFilter: "区分讨论与执行",
  strictFilter: "严格关键词",
  guidance: "预测偏好（可选）",
  guideExample: "例如：给出设计后，我一般先问实际成本和兼容性。尽量用中文，保留专业术语。",
  guideHint: "会作为偏好随上下文发给所选模型，请勿填写隐私或密钥。",
  cycleKeys: "切换候选",
  buttons: "仅点击箭头",
  lastContext: "最近输入估算",
  rounds: "轮",
  usable: "有效候选",
  multiHint: "所有候选和思考共用一次输出预算。依据不足或过滤后，实际条数可能更少。",
  title: "下一句预测",
  enabled: "启用下一句预测",
  acceptKey: "采纳快捷键",
  clickOnly: "仅点击采纳",
  right: "右方向键 →",
  shortcutHint: "仅在输入框有可采纳的灰字时生效。Esc 忽略建议。",
  intro: "每轮最多额外请求一次模型，可能产生费用。采纳只会填入草稿。",
  model: "预测模型",
  follow: "跟随当前会话",
  refresh: "刷新模型和用量",
  routeHint: "所选模型会收到本会话的对话片段，以及已启用的目标、约束、语气特征和预测偏好。",
  noModels: "未获取到模型列表。可先跟随当前会话，或在 DSH 配置模型后刷新。",
  missing: "当前不可用",
  missingHint: "列表中没有已保存的模型。请选择可用模型或刷新列表。",
  thinking: "启用思考",
  effort: "思考强度",
  off: "已关闭",
  modelDefault: "模型默认",
  fallback: "跟随会话时，若所选强度不可用，将采用模型支持的最低思考档位。",
  defaultThinking: "该模型不支持显式关闭思考，关闭时将沿用服务商默认设置。",
  followThinking: "优先关闭思考。若会话模型不支持关闭，将沿用服务商默认设置。",
  noEffort: "此模型未提供可选的思考强度。",
  thinkingCost: "思考会占用输出预算。预算不足时可能得不到建议。",
  contextBudget: "上下文预算",
  maxOutputTokens: "最大输出",
  maxChars: "单条上限",
  chars: "字符",
  trigger: "触发方式",
  prefetch: "回复后预取",
  intent: "按需生成",
  delayMs: "触发延迟",
  timeoutMs: "请求超时",
  prefetchHint: "新回复结束后预取。已有对话若错过预取，可在空编辑区悬停或主动聚焦补触发。",
  intentHint: "有已完成的对话时，悬停或主动聚焦空编辑区才请求。仅打开页面不会生成。",
  lastResult: "最近一次预测",
  suggestion: "已生成建议",
  unavailable: "未找到可用的已完成回合",
  cancelled: "已取消",
  "no-route": "模型不可用，请刷新模型列表",
  "no-context": "上下文不足或无需跟进",
  "provider-error": "调用失败，请检查模型配置",
  incomplete: "模型未完成回复",
  timeout: "请求超时，可关闭思考或增加超时时间",
  truncated: "达到输出上限，可关闭思考或增加最大输出",
  "no-suggestion": "模型未给出建议，或候选未通过过滤",
  budgetHint: "输入预算包含提示词，按文本估算。实际用量以服务商计费为准。",
  invalid: "请填写 {min} 至 {max} 的整数",
  usage: "本次运行",
  calls: "{count} 次请求",
  suggestions: "{count} 轮有建议",
  input: "输入 {count} tokens",
  output: "输出 {count} tokens",
  cache: "复用 {count} 次",
  save: "保存设置",
  saving: "保存中…",
  saved: "设置已保存",
  reset: "恢复默认",
  changed: "有未保存的更改",
  loading: "正在读取设置…",
  retry: "重试",
  loadError: "无法读取设置，请检查 DSH 连接后重试。",
  saveError: "保存失败。请检查模型和参数后重试。",
  refreshed: "已刷新模型和用量"
};
var en = {
  preset: "Prediction preset",
  quality: "Quality",
  balanced: "Balanced",
  economy: "Economy",
  custom: "Custom",
  summary: "{turns} turns · Up to {count} suggestions · {input} in / {output} out (tokens)",
  presetHint: "Editing a preset creates a custom profile. The model and shortcuts stay unchanged. More context and reasoning can increase cost and latency.",
  historyTurns: "Conversation turns",
  candidates: "Suggestions",
  memoryBudget: "Goal and constraints",
  lengthPreference: "Length preference",
  detailed: "Detailed",
  auto: "Automatic",
  concise: "Concise",
  detailedHint: "Include relevant context, the request and key constraints. Simple questions can be short, complex requests can use several sentences.",
  autoHint: "Let the model choose the length based on the task and conversation.",
  conciseHint: "Keep it short while preserving important conditions.",
  style: "Session style",
  styleSamples: "Style samples",
  normal: "Moderate",
  strong: "Strong",
  styleHint: "Learn common openings, length and punctuation in this thread only. The goal budget is part of the input limit. Set it to 0 to skip extra extraction.",
  ranking: "Ranking",
  smartRank: "Contextual ranking",
  modelRank: "Model order",
  filter: "Filtering",
  smartFilter: "Distinguish discussion from action",
  strictFilter: "Strict keywords",
  guidance: "Prediction preferences (optional)",
  guideExample: "After a design I usually ask about cost and compatibility.",
  guideHint: "Shared with the selected model. Do not include personal information or credentials.",
  cycleKeys: "Cycle suggestions",
  buttons: "Buttons only",
  lastContext: "Last estimated input",
  rounds: "turns",
  usable: "Candidates",
  multiHint: "Suggestions and reasoning share one output budget. Limited context or filtering can reduce the count.",
  title: "Next prompt",
  enabled: "Suggest my next prompt",
  acceptKey: "Accept shortcut",
  clickOnly: "Button only",
  right: "Right arrow →",
  shortcutHint: "Active only when a suggestion is visible. Esc dismisses it.",
  intro: "Up to one extra model request per turn. Charges may apply. Accepting only fills the draft.",
  model: "Prediction model",
  follow: "Use the current session model",
  refresh: "Refresh models and usage",
  routeHint: "The selected model receives excerpts from this thread, plus enabled goal, constraint, style and preference data.",
  noModels: "No models found. Use the session model or configure models in DSH and refresh.",
  missing: "Unavailable",
  missingHint: "The saved model is missing. Choose an available model or refresh the list.",
  thinking: "Enable thinking",
  effort: "Reasoning effort",
  off: "Off",
  modelDefault: "Model default",
  fallback: "If the session model lacks the selected level, the lowest supported reasoning level will be used.",
  defaultThinking: "This model cannot explicitly disable thinking. Turning it off uses the provider default.",
  followThinking: "Disable thinking when supported. Otherwise use the provider default.",
  noEffort: "This model has no selectable reasoning levels.",
  thinkingCost: "Thinking uses output tokens. A small budget may leave no room for a suggestion.",
  contextBudget: "Context budget",
  maxOutputTokens: "Max output",
  maxChars: "Limit per draft",
  chars: "characters",
  trigger: "Trigger",
  prefetch: "After a reply",
  intent: "On demand",
  delayMs: "Delay",
  timeoutMs: "Timeout",
  prefetchHint: "Prefetch after a new reply. Hover or focus an empty editor to catch up on a missed turn.",
  intentHint: "Wait for a deliberate hover or focus in a thread with a completed reply. Opening it alone makes no request.",
  lastResult: "Last prediction",
  suggestion: "Suggestion ready",
  unavailable: "No eligible completed turn",
  cancelled: "Cancelled",
  "no-route": "Model unavailable. Refresh the list.",
  "no-context": "Insufficient context or no follow-up needed",
  "provider-error": "Check model configuration",
  incomplete: "Incomplete response",
  timeout: "Timed out. Disable thinking or increase the timeout.",
  truncated: "Output limit reached. Disable thinking or increase the token limit.",
  "no-suggestion": "The model abstained or the suggestion was filtered out",
  budgetHint: "The estimated input budget includes instructions. Actual usage depends on the provider.",
  invalid: "Enter a whole number from {min} to {max}",
  usage: "Since startup",
  calls: "{count} requests",
  suggestions: "{count} rounds with suggestions",
  input: "{count} input tokens",
  output: "{count} output tokens",
  cache: "{count} reuses",
  save: "Save settings",
  saving: "Saving…",
  saved: "Settings saved",
  reset: "Restore defaults",
  changed: "Unsaved changes",
  loading: "Loading settings…",
  retry: "Retry",
  loadError: "Could not load settings. Check your DSH connection and try again.",
  saveError: "Could not save settings. Check the model and parameters and try again.",
  refreshed: "Models and usage refreshed"
};
function Toggle({ text, name, checked, disabled, onChange }) {
  return /* @__PURE__ */ import_react2.default.createElement("label", { className: "cqq-dnp-toggle" }, /* @__PURE__ */ import_react2.default.createElement("span", null, text), /* @__PURE__ */ import_react2.default.createElement(
    "input",
    {
      type: "checkbox",
      role: "switch",
      name,
      checked,
      disabled,
      onChange: (event) => onChange(event.target.checked)
    }
  ));
}
function Numeric({ t, field, unit, draft, edit }) {
  const [min, max] = LIMITS[field];
  const invalid = !validNumber(field, draft[field]);
  return /* @__PURE__ */ import_react2.default.createElement("label", null, /* @__PURE__ */ import_react2.default.createElement("span", null, t(field), " ", /* @__PURE__ */ import_react2.default.createElement("small", null, unit)), /* @__PURE__ */ import_react2.default.createElement(
    "input",
    {
      type: "number",
      name: field,
      min,
      max,
      step: 1,
      required: true,
      "aria-invalid": invalid,
      value: draft[field],
      onChange: (event) => edit({ [field]: event.target.value === "" ? "" : event.target.valueAsNumber })
    }
  ), invalid && /* @__PURE__ */ import_react2.default.createElement("small", { className: "cqq-dnp-error" }, t("invalid", { min, max })));
}
function Suggestions({ t, draft, edit }) {
  const [min, max] = LIMITS.candidates;
  return /* @__PURE__ */ import_react2.default.createElement("section", { className: "cqq-dnp-group" }, /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-line" }, /* @__PURE__ */ import_react2.default.createElement("span", null, t("candidates")), /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-count", role: "group", "aria-label": t("candidates") }, Array.from({ length: max - min + 1 }, (_, i) => i + min).map((n) => /* @__PURE__ */ import_react2.default.createElement(
    "button",
    {
      key: n,
      type: "button",
      "aria-pressed": draft.candidates === n,
      onClick: () => edit({ candidates: n })
    },
    n
  )))), /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-grid" }, /* @__PURE__ */ import_react2.default.createElement("label", null, /* @__PURE__ */ import_react2.default.createElement("span", null, t("lengthPreference")), /* @__PURE__ */ import_react2.default.createElement(
    "select",
    {
      name: "lengthPreference",
      value: draft.lengthPreference,
      onChange: (e) => edit({ lengthPreference: e.target.value })
    },
    LENGTH_PREFERENCES.map((key) => /* @__PURE__ */ import_react2.default.createElement("option", { key, value: key }, t(key)))
  )), /* @__PURE__ */ import_react2.default.createElement(Numeric, { t, draft, edit, field: "maxChars", unit: t("chars") }), /* @__PURE__ */ import_react2.default.createElement(Numeric, { t, draft, edit, field: "maxOutputTokens", unit: "tokens" })), /* @__PURE__ */ import_react2.default.createElement("p", null, t(draft.lengthPreference + "Hint"), " ", t("multiHint")));
}
function Usage({ t, stats }) {
  if (!stats) return null;
  return /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-usage" }, /* @__PURE__ */ import_react2.default.createElement("b", null, t("usage")), [["calls", "calls"], ["suggestions", "suggestions"], ["input", "inputTokens"], ["output", "outputTokens"], ["cache", "cacheHits"]].map(([key, field]) => /* @__PURE__ */ import_react2.default.createElement("span", { key }, t(key, { count: stats[field].toLocaleString() }))), stats.lastOutcome && /* @__PURE__ */ import_react2.default.createElement("span", { className: "cqq-dnp-last-outcome" }, t("lastResult"), " · ", t(stats.lastOutcome)), !!stats.lastTurns && /* @__PURE__ */ import_react2.default.createElement("span", null, t("lastContext"), " ≈ ", stats.lastInputEstimate, " tokens · ", stats.lastTurns, " ", t("rounds"), " · ", t("usable"), " ", stats.lastCandidates ?? 0));
}
function Settings({ t, api, view }) {
  const current = (0, import_react2.useSyncExternalStore)(api.subscribe, api.getSettings);
  const [data, setData] = (0, import_react2.useState)(null);
  const [edits, setEdits] = (0, import_react2.useState)({});
  const [refresh, setRefresh] = (0, import_react2.useState)(0);
  const [status, setStatus] = (0, import_react2.useState)("loading");
  const busy = status === "loading" || status === "saving";
  const failed = status === "loadError" || status === "saveError";
  (0, import_react2.useEffect)(() => {
    let active = true;
    api.load().then((result) => {
      if (!active) return;
      setData(result);
      setStatus(refresh ? "refreshed" : "");
    }, () => {
      if (active) setStatus("loadError");
    });
    return () => {
      active = false;
    };
  }, [api, refresh]);
  const reload = () => {
    setStatus("loading");
    setRefresh((value) => value + 1);
  };
  if (!data) return /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-settings", role: failed ? "alert" : "status" }, /* @__PURE__ */ import_react2.default.createElement("style", null, settings_default), /* @__PURE__ */ import_react2.default.createElement("span", null, t(status)), failed && /* @__PURE__ */ import_react2.default.createElement("button", { type: "button", onClick: reload }, t("retry")));
  const { models, defaults, stats } = data;
  const saved = current ?? data.settings;
  const draft = { ...saved, ...edits };
  const dirty = Object.keys(edits).some((key) => draft[key] !== saved[key]);
  const { choices, effort, missing, canDisable } = capabilities(models, draft);
  const invalid = Object.keys(LIMITS).some((key) => !validNumber(key, draft[key]));
  const activeEffort = draft.thinking && !!effort;
  const edit = (patch) => {
    setStatus("");
    setEdits((old) => {
      const next = { ...old, ...editSettings({ ...saved, ...old }, patch) };
      for (const key of Object.keys(next)) if (next[key] === saved[key]) delete next[key];
      return next;
    });
  };
  async function save(event) {
    event.preventDefault();
    if (!dirty || busy || invalid || missing && draft.enabled) return;
    setStatus("saving");
    try {
      const settings = await api.save(draft);
      setData((old) => ({ ...old, settings }));
      setEdits({});
      setStatus("saved");
    } catch {
      setStatus("saveError");
    }
  }
  const numberProps = { t, draft, edit };
  return /* @__PURE__ */ import_react2.default.createElement("form", { className: "cqq-dnp-settings", "aria-label": t("title"), onSubmit: save, noValidate: true }, /* @__PURE__ */ import_react2.default.createElement("style", null, settings_default), view !== "page" && /* @__PURE__ */ import_react2.default.createElement("h2", null, t("title")), /* @__PURE__ */ import_react2.default.createElement("fieldset", { disabled: busy }, /* @__PURE__ */ import_react2.default.createElement("section", { className: "cqq-dnp-group" }, /* @__PURE__ */ import_react2.default.createElement(Toggle, { name: "enabled", text: t("enabled"), checked: draft.enabled, onChange: (enabled) => edit({ enabled }) }), /* @__PURE__ */ import_react2.default.createElement("p", null, t("intro")), /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-presets", role: "group", "aria-label": t("preset") }, [...Object.keys(PRESETS), "custom"].map((key) => /* @__PURE__ */ import_react2.default.createElement(
    "button",
    {
      key,
      type: "button",
      "aria-pressed": draft.preset === key,
      onClick: () => edit({ preset: key })
    },
    t(key)
  ))), !invalid && /* @__PURE__ */ import_react2.default.createElement("p", { className: "cqq-dnp-summary" }, t("summary", {
    turns: draft.historyTurns,
    count: draft.candidates,
    input: draft.contextBudget.toLocaleString(),
    output: draft.maxOutputTokens.toLocaleString()
  })), /* @__PURE__ */ import_react2.default.createElement("p", null, t("presetHint"))), /* @__PURE__ */ import_react2.default.createElement(Suggestions, { ...numberProps }), /* @__PURE__ */ import_react2.default.createElement("section", { className: "cqq-dnp-group" }, /* @__PURE__ */ import_react2.default.createElement("label", { className: "cqq-dnp-line" }, /* @__PURE__ */ import_react2.default.createElement("span", null, t("acceptKey")), /* @__PURE__ */ import_react2.default.createElement(
    "select",
    {
      name: "acceptKey",
      "aria-label": t("acceptKey"),
      value: draft.acceptKey,
      onChange: (event) => edit({ acceptKey: event.target.value })
    },
    ACCEPT_KEYS.map((key) => /* @__PURE__ */ import_react2.default.createElement("option", { key, value: key }, key === "none" ? t("clickOnly") : key === "ArrowRight" ? t("right") : acceptKeyLabel(key)))
  )), /* @__PURE__ */ import_react2.default.createElement("p", null, t("shortcutHint")), /* @__PURE__ */ import_react2.default.createElement("label", { className: "cqq-dnp-line" }, /* @__PURE__ */ import_react2.default.createElement("span", null, t("cycleKeys")), /* @__PURE__ */ import_react2.default.createElement("select", { name: "cycleKeys", value: draft.cycleKeys, onChange: (e) => edit({ cycleKeys: e.target.value }) }, /* @__PURE__ */ import_react2.default.createElement("option", { value: "alt" }, "Alt + ↑ / ↓"), /* @__PURE__ */ import_react2.default.createElement("option", { value: "ctrl" }, "Ctrl + ↑ / ↓"), /* @__PURE__ */ import_react2.default.createElement("option", { value: "none" }, t("buttons"))))), /* @__PURE__ */ import_react2.default.createElement("section", { className: "cqq-dnp-group" }, /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-line" }, /* @__PURE__ */ import_react2.default.createElement("span", null, t("model")), /* @__PURE__ */ import_react2.default.createElement("button", { className: "cqq-dnp-refresh", type: "button", onClick: reload }, t("refresh"))), /* @__PURE__ */ import_react2.default.createElement(
    "select",
    {
      name: "model",
      value: routeId(draft),
      "aria-label": t("model"),
      onChange: (event) => edit(chooseRoute(models, draft, event.target.value))
    },
    /* @__PURE__ */ import_react2.default.createElement("option", { value: "" }, t("follow")),
    missing && /* @__PURE__ */ import_react2.default.createElement("option", { disabled: true, value: routeId(draft) }, draft.provider, " / ", draft.model, " · ", t("missing")),
    models.map((model) => /* @__PURE__ */ import_react2.default.createElement("option", { key: routeId(model), value: routeId(model) }, model.label || model.model, " · ", model.provider))
  ), /* @__PURE__ */ import_react2.default.createElement("p", { className: missing ? "cqq-dnp-error" : "" }, t(missing ? "missingHint" : models.length ? "routeHint" : "noModels")), /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-grid cqq-dnp-reasoning" }, /* @__PURE__ */ import_react2.default.createElement(
    Toggle,
    {
      name: "thinking",
      text: t("thinking"),
      disabled: missing || !choices.length,
      checked: activeEffort,
      onChange: (thinking) => edit({ thinking, effort })
    }
  ), /* @__PURE__ */ import_react2.default.createElement("label", { className: "cqq-dnp-line" }, /* @__PURE__ */ import_react2.default.createElement("span", null, t("effort")), /* @__PURE__ */ import_react2.default.createElement(
    "select",
    {
      name: "effort",
      disabled: !activeEffort,
      value: activeEffort ? effort : "",
      onChange: (event) => edit({ effort: event.target.value })
    },
    activeEffort ? choices.map((level) => /* @__PURE__ */ import_react2.default.createElement("option", { key: level, value: level }, level)) : /* @__PURE__ */ import_react2.default.createElement("option", { value: "" }, t(!draft.model || canDisable ? "off" : "modelDefault"))
  ))), !missing && /* @__PURE__ */ import_react2.default.createElement("p", null, activeEffort ? [!draft.model && t("fallback"), t("thinkingCost")].filter(Boolean).join(" ") : !draft.model ? t("followThinking") : !canDisable ? t("defaultThinking") : !choices.length ? t("noEffort") : null)), /* @__PURE__ */ import_react2.default.createElement("section", { className: "cqq-dnp-group" }, /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-grid" }, /* @__PURE__ */ import_react2.default.createElement(Numeric, { ...numberProps, field: "historyTurns" }), /* @__PURE__ */ import_react2.default.createElement(Numeric, { ...numberProps, field: "contextBudget", unit: "tokens" }), /* @__PURE__ */ import_react2.default.createElement(Numeric, { ...numberProps, field: "memoryBudget", unit: "tokens" })), /* @__PURE__ */ import_react2.default.createElement("p", null, t("budgetHint")), /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-grid cqq-dnp-reasoning" }, /* @__PURE__ */ import_react2.default.createElement("label", null, /* @__PURE__ */ import_react2.default.createElement("span", null, t("style")), /* @__PURE__ */ import_react2.default.createElement("select", { name: "style", value: draft.style, onChange: (e) => edit({ style: e.target.value }) }, ["off", "normal", "strong"].map((key) => /* @__PURE__ */ import_react2.default.createElement("option", { key, value: key }, t(key))))), /* @__PURE__ */ import_react2.default.createElement(Numeric, { ...numberProps, field: "styleSamples" })), /* @__PURE__ */ import_react2.default.createElement("p", null, t("styleHint")), /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-grid cqq-dnp-reasoning" }, /* @__PURE__ */ import_react2.default.createElement("label", null, /* @__PURE__ */ import_react2.default.createElement("span", null, t("ranking")), /* @__PURE__ */ import_react2.default.createElement("select", { name: "ranking", value: draft.ranking, onChange: (e) => edit({ ranking: e.target.value }) }, /* @__PURE__ */ import_react2.default.createElement("option", { value: "smart" }, t("smartRank")), /* @__PURE__ */ import_react2.default.createElement("option", { value: "model" }, t("modelRank")))), /* @__PURE__ */ import_react2.default.createElement("label", null, /* @__PURE__ */ import_react2.default.createElement("span", null, t("filter")), /* @__PURE__ */ import_react2.default.createElement("select", { name: "filter", value: draft.filter, onChange: (e) => edit({ filter: e.target.value }) }, /* @__PURE__ */ import_react2.default.createElement("option", { value: "smart" }, t("smartFilter")), /* @__PURE__ */ import_react2.default.createElement("option", { value: "strict" }, t("strictFilter"))))), /* @__PURE__ */ import_react2.default.createElement("label", null, /* @__PURE__ */ import_react2.default.createElement("span", null, t("guidance"), " · ", draft.guidance.length, "/500"), /* @__PURE__ */ import_react2.default.createElement(
    "textarea",
    {
      name: "guidance",
      rows: 2,
      value: draft.guidance,
      maxLength: 500,
      placeholder: t("guideExample"),
      onChange: (e) => edit({ guidance: e.target.value })
    }
  )), /* @__PURE__ */ import_react2.default.createElement("p", null, t("guideHint"))), /* @__PURE__ */ import_react2.default.createElement("section", { className: "cqq-dnp-group" }, /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-grid" }, /* @__PURE__ */ import_react2.default.createElement("label", null, /* @__PURE__ */ import_react2.default.createElement("span", null, t("trigger")), /* @__PURE__ */ import_react2.default.createElement("select", { name: "trigger", value: draft.trigger, onChange: (event) => edit({ trigger: event.target.value }) }, /* @__PURE__ */ import_react2.default.createElement("option", { value: "prefetch" }, t("prefetch")), /* @__PURE__ */ import_react2.default.createElement("option", { value: "intent" }, t("intent")))), /* @__PURE__ */ import_react2.default.createElement(Numeric, { ...numberProps, field: "delayMs", unit: "ms" }), /* @__PURE__ */ import_react2.default.createElement(Numeric, { ...numberProps, field: "timeoutMs", unit: "ms" })), /* @__PURE__ */ import_react2.default.createElement("p", null, t(draft.trigger + "Hint")))), /* @__PURE__ */ import_react2.default.createElement(Usage, { t, stats }), /* @__PURE__ */ import_react2.default.createElement("div", { className: "cqq-dnp-actions" }, /* @__PURE__ */ import_react2.default.createElement("span", { role: failed ? "alert" : "status", className: failed ? "cqq-dnp-error" : "" }, status ? t(status) : dirty ? t("changed") : ""), /* @__PURE__ */ import_react2.default.createElement("button", { type: "button", disabled: busy, onClick: () => edit({ ...defaults, customProfile: draft.customProfile }) }, t("reset")), /* @__PURE__ */ import_react2.default.createElement("button", { type: "submit", disabled: !dirty || busy || invalid || missing && draft.enabled }, t(status === "saving" ? "saving" : "save"))));
}
function registerSettings(ctx, api) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), "chuanqq-dsh-next-prompt: settings labels");
  const t = ctx.locale.bind(NS);
  const Panel = (props) => /* @__PURE__ */ import_react2.default.createElement(Settings, { ...props, api });
  for (const entry of [
    { name: "plugins.bundle.config", key: PACKAGE },
    { name: "settings.section", id: "chuanqq-dsh-next-prompt", order: 64, label: () => t("title") }
  ]) {
    ctx.slots.inject(entry.name, () => ctx.slots.register({ ...entry, locale: NS }, Panel));
  }
}

// src/client.js
var inject = ["slots", "sessions", "locale", "conversation"];
async function post(payload, signal, onStart) {
  const response = await fetch(API_PATH.slice(1), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal
  });
  if (!response.ok) throw new Error("chuanqq-dsh-next-prompt: HTTP " + response.status);
  if (!signal.aborted && response.headers.get("x-chuanqq-dsh-next-prompt") === "generating") onStart?.();
  return response.json();
}
function apply(ctx) {
  const listeners = /* @__PURE__ */ new Set();
  let settings = null;
  let revision = 0;
  const update = (value) => {
    if (settings && value && Object.keys(value).every((key) => value[key] === settings[key])) return;
    const reset = predictionSettingsChanged(settings, value);
    settings = value;
    for (const listener of listeners) listener(reset);
  };
  const lifecycle = new AbortController();
  const read = async () => {
    const current = ++revision;
    try {
      const value = await post({ op: "read" }, lifecycle.signal);
      if (current === revision) update(value);
    } catch {
      if (current === revision && !lifecycle.signal.aborted) update(null);
    }
  };
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("chuanqq-dsh-next-prompt") : null;
  const api = {
    getSettings: () => settings,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribePrediction(listener) {
      return api.subscribe((reset) => {
        if (reset) listener();
      });
    },
    async load() {
      const current = ++revision;
      const result = await post({ op: "load" }, lifecycle.signal);
      if (current === revision) update(result.settings);
      return result;
    },
    async save(next) {
      const value = await post({ op: "save", settings: next }, lifecycle.signal);
      revision++;
      update(value);
      channel?.postMessage("refresh");
      return value;
    },
    predict(sessionId, signal, turn, { recover, onStart }) {
      const deadline = AbortSignal.timeout(settings.timeoutMs + 2500);
      return post(
        { op: "predict", sessionId, turn, recover },
        AbortSignal.any([signal, deadline, lifecycle.signal]),
        onStart
      );
    }
  };
  ctx.effect(() => {
    channel?.addEventListener("message", read);
    window.addEventListener("focus", read);
    void read();
    return () => {
      lifecycle.abort();
      channel?.close();
      window.removeEventListener("focus", read);
      listeners.clear();
    };
  }, "chuanqq-dsh-next-prompt: preference sync");
  ctx.on("connection/reset", read);
  registerSettings(ctx, api);
  registerComposer(ctx, api);
}
return module.exports; } });
