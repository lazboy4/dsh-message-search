/**
 * Host half of the message-search bundle.
 *
 * Serves one authenticated JSON endpoint over the composition web server:
 *   POST /message-search/query  { mode: 'sessions' | 'events', ... } -> { ok, value | error }
 *
 * It is a thin projection over the Host FTS5 index service (`sessionQuery`), so
 * the Client never has to page a transcript to search it.
 */

export const name = 'dsh-message-search'

/** Services required before the endpoint can be mounted. */
export const inject = ['webServer', 'connection', 'sessionQuery']

/** Exact route serving the search endpoint. */
const ROUTE = '/message-search/query'

/** Largest request body accepted, in bytes. */
const MAX_BODY_BYTES = 64 * 1024

/** Message types that carry searchable text per role. */
const ROLE_TYPES = {
  user: ['user/message'],
  assistant: ['assistant/message'],
}

/**
 * Build the metadata filters for one search request.
 * @param role - `all`, `user` or `assistant`.
 * @returns event filters limiting type and surface.
 */
function filtersFor(role) {
  const types = ROLE_TYPES[role]
  const filters = [{ kind: 'surface', values: ['current'] }]
  if (types !== undefined) filters.unshift({ kind: 'type', values: types })
  return filters
}

/**
 * Keep only the fields the panel renders.
 * @param hit - one search hit from the Host index.
 * @returns compact JSON payload.
 */
function projectSessionHit(hit) {
  const header = hit.header ?? {}
  const match = hit.bestMatch ?? {}
  return {
    sessionId: String(header.id ?? ''),
    createdAt: typeof header.createdAt === 'number' ? header.createdAt : undefined,
    cwd: typeof header.cwd === 'string' ? header.cwd : undefined,
    live: hit.live === true,
    persisted: hit.persisted === true,
    snippet: String(match.snippet ?? ''),
    type: typeof match.type === 'string' ? match.type : undefined,
    seq: typeof match.seq === 'number' ? match.seq : undefined,
    time: typeof match.time === 'number' ? match.time : undefined,
  }
}

/**
 * Normalise a limit coming from the browser.
 * @param value - requested page size.
 * @param fallback - default page size.
 * @returns an integer between 1 and 100.
 */
function limitOf(value, fallback) {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback
  return Math.min(100, Math.max(1, n))
}

/**
 * Read a whole request body as UTF-8 text.
 * @param req - Node incoming request.
 * @returns the decoded body.
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('request body too large'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/**
 * Send a JSON response.
 * @param res - Node server response.
 * @param status - HTTP status.
 * @param payload - JSON-serialisable body.
 */
function sendJson(res, status, payload) {
  const text = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  })
  res.end(text)
}

/**
 * Mount the search endpoint.
 * @param ctx - plugin Context.
 */
export function apply(ctx) {
  const query = ctx.get('sessionQuery')

  const handle = async (body, exec) => {
    const text = typeof body.query === 'string' ? body.query.trim() : ''
    if (text === '') return { ok: true, value: { items: [], nextCursor: undefined } }
    const role = body.role === 'user' || body.role === 'assistant' ? body.role : 'all'
    const limit = limitOf(body.limit, 30)
    const cursor = typeof body.cursor === 'string' && body.cursor !== '' ? body.cursor : undefined

    if (body.mode === 'sessions') {
      const page = await query.searchSessions({
        query: text,
        eventFilters: filtersFor(role),
        limit,
        cursor,
      }, exec)
      return {
        ok: true,
        value: { items: page.items.map(projectSessionHit), nextCursor: page.nextCursor },
      }
    }

    if (body.mode === 'events') {
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
      if (sessionId === '') {
        return { ok: false, error: { code: 'SESSION_SEARCH_NO_SESSION', message: 'sessionId is required' } }
      }
      const page = await query.searchEvents({
        sessionId,
        query: text,
        filters: filtersFor(role),
        limit,
        cursor,
      }, exec)
      return {
        ok: true,
        value: {
          sessionId,
          items: page.items.map(item => ({
            snippet: String(item.snippet ?? ''),
            type: typeof item.type === 'string' ? item.type : undefined,
            seq: typeof item.seq === 'number' ? item.seq : undefined,
            time: typeof item.time === 'number' ? item.time : undefined,
          })),
          nextCursor: page.nextCursor,
        },
      }
    }

    return { ok: false, error: { code: 'SESSION_SEARCH_UNKNOWN_MODE', message: String(body.mode) } }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE,
    handler: async (req, res) => {
      const rejection = ctx.connection.requestRejection(req)
      if (rejection !== undefined) {
        res.writeHead(rejection, { 'content-type': 'text/plain; charset=utf-8' })
        res.end('rejected')
        return
      }
      if (req.method !== 'POST') {
        res.writeHead(405, { allow: 'POST', 'content-type': 'text/plain; charset=utf-8' })
        res.end('method not allowed')
        return
      }
      let body
      try {
        body = JSON.parse(await readBody(req))
      } catch (error) {
        const status = typeof error?.status === 'number' ? error.status : 400
        sendJson(res, status, { ok: false, error: { code: 'SESSION_SEARCH_BAD_REQUEST', message: 'invalid JSON' } })
        return
      }
      if (body === null || typeof body !== 'object') {
        sendJson(res, 400, { ok: false, error: { code: 'SESSION_SEARCH_BAD_REQUEST', message: 'body must be an object' } })
        return
      }
      try {
        const result = await handle(body, { signal: undefined })
        sendJson(res, result.ok ? 200 : 500, result)
      } catch (error) {
        const code = typeof error?.code === 'string' ? error.code : 'SESSION_SEARCH_FAILED'
        const message = error instanceof Error ? error.message : String(error)
        sendJson(res, 500, { ok: false, error: { code, message } })
      }
    },
  }), 'message-search: query route')

  if (query === undefined) {
    ctx.logger?.warn?.('message-search: sessionQuery service is missing; the endpoint answers errors')
  }
}
