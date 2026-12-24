import AppError from './AppError.js'

/**
 * Fábrica interna para gerar subclasses semânticas sem menção a transporte/HTTP.
 */
function createSemanticErrorClass(defaultCode, defaultTitle) {
    return class extends AppError {
        /**
         * @param {string} detail
         * @param {{ code?: string, title?: string, cause?: unknown }} [options]
         */
        constructor(detail, { code = defaultCode, title = defaultTitle, cause } = {}) {
            super({ code, title, detail, cause })
        }
    }
}

export class ValidationError extends createSemanticErrorClass('VALIDATION_ERROR', 'Dados inválidos') {}
export class UnauthorizedError extends createSemanticErrorClass('UNAUTHORIZED', 'Não autenticado') {}
export class ForbiddenError extends createSemanticErrorClass('FORBIDDEN', 'Acesso negado') {}
export class NotFoundError extends createSemanticErrorClass('NOT_FOUND', 'Não encontrado') {}
export class ConflictError extends createSemanticErrorClass('CONFLICT', 'Conflito de estado') {}
export class DomainError extends createSemanticErrorClass('DOMAIN_ERROR', 'Regra de negócio violada') {}
export class TooManyRequestsError extends createSemanticErrorClass('TOO_MANY_REQUESTS', 'Muitas requisições') {}
