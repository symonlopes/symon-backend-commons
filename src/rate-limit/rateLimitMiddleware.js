import { TooManyRequestsError } from '../errors/index.js'
import RateLimiter from './RateLimiter.js'

const defaultKeyGenerator = (req) => req.ip || req.socket?.remoteAddress || 'unknown'

/**
 * Cria uma fábrica de middlewares Express de rate limit agnóstica de projeto.
 * Encaminha bloqueios via `next(TooManyRequestsError)` para o errorMiddleware central.
 *
 * @param {{
 *   getClient?: () => import('redis').RedisClientType,
 *   prefix?: string,
 *   failOpen?: boolean,
 *   rateLimiter?: RateLimiter
 * }} options
 */
export function createRateLimitMiddleware({
    getClient,
    prefix = 'rl:',
    failOpen = true,
    rateLimiter,
} = {}) {
    const limiter = rateLimiter || new RateLimiter({ getClient, prefix, failOpen })

    /**
     * Cria um middleware Express configurado para uma rota específica.
     *
     * @param {{
     *   scope: string,
     *   maxRequests: number,
     *   windowSeconds: number,
     *   banSeconds?: number,
     *   keyGenerator?: (req: import('express').Request) => string,
     *   skip?: (req: import('express').Request) => boolean,
     *   message?: string
     * }} routeOptions
     */
    return function rateLimit({
        scope,
        maxRequests,
        windowSeconds,
        banSeconds = 0,
        keyGenerator = defaultKeyGenerator,
        skip,
        message = 'Muitas requisições. Tente novamente mais tarde.',
    }) {
        if (!scope || typeof scope !== 'string' || !scope.trim()) {
            throw new Error('rateLimit requer "scope" como string não vazia.')
        }
        if (!Number.isInteger(maxRequests) || maxRequests <= 0) {
            throw new Error('rateLimit requer "maxRequests" como inteiro positivo.')
        }
        if (!Number.isInteger(windowSeconds) || windowSeconds <= 0) {
            throw new Error('rateLimit requer "windowSeconds" como inteiro positivo.')
        }
        if (!Number.isInteger(banSeconds) || banSeconds < 0) {
            throw new Error('rateLimit requer "banSeconds" como inteiro maior ou igual a zero.')
        }
        if (typeof keyGenerator !== 'function') {
            throw new Error('rateLimit requer "keyGenerator" como função.')
        }

        return async (req, res, next) => {
            try {
                if (skip && skip(req)) {
                    return next()
                }

                const key = String(keyGenerator(req) || 'unknown')
                const result = await limiter.consume({
                    scope,
                    key,
                    maxRequests,
                    windowSeconds,
                    banSeconds,
                })

                res.set('X-RateLimit-Limit', String(maxRequests))
                res.set('X-RateLimit-Remaining', String(result.remaining))

                if (!result.allowed) {
                    res.set('Retry-After', String(result.retryAfterSeconds))
                    return next(new TooManyRequestsError(message, {
                        code: result.banned ? 'RATE_LIMIT_BANNED' : 'RATE_LIMIT_EXCEEDED',
                    }))
                }

                return next()
            } catch (err) {
                return next(err)
            }
        }
    }
}
