import { z } from 'zod'
import { ACCEPT_KEYS, API_PATH, DEFAULTS, LENGTH_PREFERENCES, LIMITS, PRESETS, PROFILE_KEYS, predictionSettingsChanged } from './src/config.js'
import { createEngine } from './src/engine.js'

export const name = 'chuanqq-dsh-next-prompt'
export const inject = ['connection', 'llm', 'modelController', 'storageDomain', 'sessionQuery']

const routePart = z.string().max(512).regex(/^[^\x00-\x1f\x7f]*$/)
const numbers = Object.fromEntries(Object.entries(LIMITS).map(([key, [min, max]]) =>
  [key, z.int().min(min).max(max)]))
const qualityFields = {
  thinking: z.boolean(),
  effort: z.string().min(1).max(100),
  ...numbers,
  style: z.enum(['off', 'normal', 'strong']),
  ranking: z.enum(['smart', 'model']),
  filter: z.enum(['smart', 'strict']),
}
const profile = z.strictObject(Object.fromEntries(PROFILE_KEYS.map(key => [key, qualityFields[key]])))
const previousCaps = { economy: 80, balanced: 200, quality: 400 }

// The storage domain also reads 0.1.x records. Preserve their model and budgets
// as custom values until a preset is explicitly applied.
export const settingsSchema = z.strictObject({
  ...qualityFields,
  preset: z.enum([...Object.keys(PRESETS), 'custom']).default('custom'),
  customProfile: profile.nullable().default(null),
  historyTurns: numbers.historyTurns.default(2),
  memoryBudget: numbers.memoryBudget.default(240),
  candidates: numbers.candidates.default(1),
  styleSamples: numbers.styleSamples.default(5),
  style: qualityFields.style.default('off'),
  ranking: qualityFields.ranking.default('smart'),
  filter: qualityFields.filter.default('smart'),
  lengthPreference: z.enum(LENGTH_PREFERENCES).optional(),
  guidance: z.string().trim().max(500).default(''),
  cycleKeys: z.enum(['alt', 'ctrl', 'none']).default('alt'),
  enabled: z.boolean(),
  acceptKey: z.enum(ACCEPT_KEYS).default(DEFAULTS.acceptKey),
  provider: routePart,
  model: routePart,
  trigger: z.enum(['prefetch', 'intent']),
}).refine(s => Boolean(s.provider) === Boolean(s.model)).transform(s => {
  // Upgrade only unmodified 0.2.0 presets. Never replace a saved custom profile.
  const preset = PRESETS[s.preset]
  if (s.lengthPreference === undefined && preset && s.maxChars === previousCaps[s.preset] &&
      PROFILE_KEYS.every(k => k === 'maxChars' || s[k] === preset[k])) s.maxChars = preset.maxChars
  s.lengthPreference ??= DEFAULTS.lengthPreference
  if (s.preset !== 'custom' && PROFILE_KEYS.some(k => s[k] !== PRESETS[s.preset][k])) s.preset = 'custom'
  if (s.preset === 'custom') s.customProfile = Object.fromEntries(PROFILE_KEYS.map(k => [k, s[k]]))
  return s
})

const operation = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('read') }),
  z.strictObject({ op: z.literal('load') }),
  z.strictObject({ op: z.literal('save'), settings: settingsSchema }),
  z.strictObject({
    op: z.literal('predict'),
    sessionId: z.string().min(1).max(256),
    turn: z.int().nonnegative().optional(),
    recover: z.boolean().optional(),
  }),
])

function json(value, status = 200) {
  return Response.json(value, { status, headers: { 'cache-control': 'no-store' } })
}

// Flush the response headers at actual model dispatch, then finish the same
// JSON document with the result. Skipped/cached calls never show progress.
export async function predictionResponse(engine, signal, payload) {
  const start = Promise.withResolvers()
  const result = engine.predict(payload.sessionId, signal, payload.turn, {
    recover: payload.recover,
    onStart: () => start.resolve(true),
  })
  if (!await Promise.race([start.promise, result.then(() => false)])) return json(await result)
  const encoder = new TextEncoder()
  return new Response(new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode(' '))
      const value = await result
      controller.enqueue(encoder.encode(JSON.stringify(value)))
      controller.close()
    },
  }), {
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store, no-transform',
      'x-accel-buffering': 'no',
      'x-chuanqq-dsh-next-prompt': 'generating',
    },
  })
}

async function modelsOf(ctx) {
  const catalog = await ctx.modelController.catalog()
  return catalog.groups.flatMap(group => group.models.map(item => ({
    provider: group.id,
    model: item.id,
    label: item.name || item.id,
    efforts: item.reasoning?.efforts.map(e => e.id) ?? [],
  })))
}

// One unreachable provider should never prevent the owner disabling predictions.
async function catalogWithin(operation, fallback) {
  let timer
  try {
    return await Promise.race([
      operation,
      new Promise(resolve => { timer = setTimeout(resolve, 4000, fallback) }),
    ])
  } catch {
    return fallback
  } finally {
    clearTimeout(timer)
  }
}

export async function apply(ctx, config = {}) {
  const defaults = settingsSchema.parse({ ...DEFAULTS, ...config })
  const storage = await ctx.storageDomain.open({
    name: 'chuanqq_dsh_next_prompt', version: 1, tables: {},
    global: { schema: settingsSchema, initial: defaults },
  })
  const settings = () => storage.global.get()
  const engine = createEngine(ctx.llm, settings, ctx.sessionQuery)
  ctx.effect(() => () => {
    engine.reset()
    return storage.close()
  }, 'chuanqq-dsh-next-prompt: shutdown')
  ctx.on('session/event', engine.observe)
  ctx.on('session/disposed', session => engine.forget(session.id))

  async function handle(request) {
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return json({}, 415)
    const body = await request.text()
    if (body.length > 8192) return json({}, 413)
    let input
    try { input = JSON.parse(body) } catch { return json({}, 400) }
    const parsed = operation.safeParse(input)
    if (!parsed.success) return json({}, 400)
    const payload = parsed.data
    switch (payload.op) {
      case 'read': return json(settings())
      case 'load': {
        const models = await catalogWithin(modelsOf(ctx), [])
        return json({ settings: settings(), models, defaults, stats: engine.stats })
      }
      case 'save': {
        const next = payload.settings
        const current = settings()
        if (next.provider && next.enabled &&
            (next.provider !== current.provider || next.model !== current.model || !current.enabled)) {
          const available = await catalogWithin(ctx.llm.isModelInCatalog(next.provider, next.model), false)
          if (!available) return json({ error: 'model-unavailable' }, 400)
        }
        await storage.global.set(next)
        if (predictionSettingsChanged(current, next)) engine.reset()
        return json(settings())
      }
      case 'predict': return predictionResponse(engine, request.signal, payload)
    }
  }

  // DSH authenticates the connection and restricts exact Fetch routes to owners.
  ctx.effect(() => ctx.connection.fetch.register({
    path: API_PATH, methods: ['POST'], requestBody: 'buffered',
    async fetch(request) {
      try { return await handle(request) }
      catch {
        // Never surface a provider exception, token or transcript to the UI.
        return json({ error: 'unavailable' }, 503)
      }
    },
  }), 'chuanqq-dsh-next-prompt: owner route')
}
