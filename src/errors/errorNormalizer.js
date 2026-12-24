import crypto from 'crypto'
import AppError from './AppError.js'
import {
    ValidationError,
    UnauthorizedError,
    ForbiddenError,
    NotFoundError,
    ConflictError,
    DomainError,
    TooManyRequestsError,
} from './SemanticErrors.js'

const SEMANTIC_STATUS_MAP = [
    [ValidationError, 400],
    [UnauthorizedError, 401],
    [ForbiddenError, 403],
    [NotFoundError, 404],
    [ConflictError, 409],
    [DomainError, 422],
    [TooManyRequestsError, 429],
]

function generateRequestId() {
    return `req_${crypto.randomBytes(4).toString('hex')}`
}

/**
 * Mapeia erros conhecidos de infraestrutura para erros semânticos da aplicação.
 */
function mapInfrastructureError(err) {
    if (err instanceof AppError) {
        return err
    }

    if (err instanceof SyntaxError && err.type === 'entity.parse.failed') {
        return new ValidationError('O corpo da requisição contém JSON malformado.', {
            code: 'INVALID_JSON',
            title: 'JSON inválido',
            cause: err,
        })
    }

    if (err && typeof err === 'object' && err.code === 11000) {
        return new ConflictError('Já existe um registro com os mesmos dados únicos.', {
            code: 'DUPLICATE_KEY',
            title: 'Registro duplicado',
            cause: err,
        })
    }

    return null
}

function resolveStatus(appError) {
    const match = SEMANTIC_STATUS_MAP.find(([ErrorClass]) => appError instanceof ErrorClass)
    return match ? match[1] : 500
}

/**
 * Normaliza qualquer exceção (AppError, Error nativo ou valor desconhecido),
 * registra o log estruturado no servidor e devolve `{ status, payload }` no contrato único.
 *
 * @param {unknown} err
 * @param {{ channel?: string, operation?: string, actor?: string|null, requestId?: string }} [context]
 * @returns {{ status: number, payload: { code: string, title: string, detail: string, requestId: string } }}
 */
export function normalizeAndLogError(err, { channel = 'APP', operation = 'UNKNOWN', actor = null, requestId } = {}) {
    const reqId = requestId || generateRequestId()
    const mapped = mapInfrastructureError(err)
    const isKnown = mapped !== null

    const status = isKnown ? resolveStatus(mapped) : 500
    const code = isKnown ? mapped.code : 'INTERNAL_ERROR'
    const title = isKnown ? mapped.title : 'Erro interno'
    const detail = isKnown ? mapped.detail : 'Não foi possível concluir a operação.'

    const logDetail = isKnown
        ? detail
        : (err instanceof Error ? err.message : String(err || 'Erro inesperado'))
    const actorSegment = actor ? ` | actor: ${actor}` : ''
    const logLine = `[${new Date().toISOString()}] ${channel}_ERROR | ${operation}${actorSegment} | status: ${status} | code: ${code} | req: ${reqId} | detalhe: ${logDetail}`

    if (status >= 500 || (isKnown && mapped.cause)) {
        console.error(logLine, isKnown ? (mapped.cause || mapped) : err)
    } else {
        console.error(logLine)
    }

    return {
        status,
        payload: {
            code,
            title,
            detail,
            requestId: reqId,
        },
    }
}
