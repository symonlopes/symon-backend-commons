import { UnauthorizedError, ForbiddenError } from '../errors/index.js'
import { hasAnyRole } from './roles.js'

const defaultIsAuthenticated = (req) => Boolean(req.isAuthenticated?.() || req.session?.user)
const defaultGetUser = (req) => req.user || req.session?.user || null

/**
 * Cria middlewares Express de autenticação e autorização agnósticos de projeto.
 * Encaminha falhas via `next(UnauthorizedError | ForbiddenError)` para o errorMiddleware central.
 *
 * @param {{
 *   isAuthenticated?: (req: import('express').Request) => boolean,
 *   getUser?: (req: import('express').Request) => ({ roles?: unknown } | null | undefined)
 * }} [options]
 */
export function createAuthMiddlewares({
    isAuthenticated = defaultIsAuthenticated,
    getUser = defaultGetUser,
} = {}) {
    function ensureAuthenticated(req, res, next) {
        if (isAuthenticated(req)) {
            return next()
        }
        return next(new UnauthorizedError('Você precisa estar autenticado para acessar este recurso.'))
    }

    /**
     * @param {string[]} roles
     */
    function requireAnyRole(roles) {
        return (req, res, next) => {
            if (!isAuthenticated(req)) {
                return next(new UnauthorizedError('Você precisa estar autenticado para acessar este recurso.'))
            }

            if (!hasAnyRole(getUser(req), roles)) {
                return next(new ForbiddenError('Você não tem permissão para acessar este recurso.'))
            }

            return next()
        }
    }

    /**
     * @param {string} role
     */
    function requireRole(role) {
        return requireAnyRole([role])
    }

    return {
        ensureAuthenticated,
        requireRole,
        requireAnyRole,
    }
}
