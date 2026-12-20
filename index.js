import { z } from 'zod'
import { ACCEPT_KEYS, API_PATH, DEFAULTS, LIMITS, predictionSettingsChanged } from './src/config.js'
import { createEngine } from './src/engine.js'

export const name = 'chuanqq-dsh-next-prompt'
export const inject = ['connection', 'llm', 'modelController', 'storageDomain', 'sessionQuery']

const routePart = z.string().max(512).regex(/^[^\x00-\x1f\x7f]*$/)
const settingsSchema = z.strictObject({
  enabled: z.boolean(),
  acceptKey: z.enum(ACCEPT_KEYS).default(DEFAULTS.acceptKey),
  provider: routePart,
  model: routePart,
  thinking: z.boolean(),
  effort: z.string().min(1).max(100),
  trigger: z.enum(['prefetch', 'intent']),
  ...Object.fromEntries(Object.entries(LIMITS).map(([key, [min, max]]) =>
    [key, z.int().min(min).max(max)])),
}).refine(s => Boolean(s.provider) === Boolean(s.model))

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
