import { NotFoundError } from './SemanticErrors.js'
import { normalizeAndLogError } from './errorNormalizer.js'

/**
 * Encaminha rotas de API inexistentes para o errorMiddleware no formato JSON padrão.
 */
export function notFoundApiMiddleware(req, res, next) {
    next(new NotFoundError(`Rota não encontrada: ${req.method} ${req.originalUrl || req.path}`, {
        code: 'ROUTE_NOT_FOUND',
    }))
}

/**
 * Adaptador Express para erros REST e de páginas HTML.
 */
export function errorMiddleware(err, req, res, next) {
    if (!err) return next()

    const url = req.originalUrl || req.path || ''
    const actor = req.user?.email || req.user?._id || req.user?.id || null
    const requestId = req.headers?.['x-request-id'] || undefined

    const { status, payload } = normalizeAndLogError(err, {
        channel: 'REST',
        operation: `${req.method} ${url}`,
        actor: actor ? String(actor) : null,
        requestId: typeof requestId === 'string' ? requestId : undefined,
    })

    if (url.startsWith('/api/') || req.headers?.accept?.includes('application/json')) {
        return res.status(status).json(payload)
    }

    return res.status(status).send(payload.title)
}
