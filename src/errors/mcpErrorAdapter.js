import { normalizeAndLogError } from './errorNormalizer.js'

/**
 * Converte qualquer exceção lançada por uma ferramenta MCP para o contrato padrão do protocolo.
 *
 * @param {unknown} err
 * @param {string} toolName
 * @param {{ user?: { email?: string, _id?: unknown, id?: unknown }, requestId?: string }} [context]
 * @returns {{ content: Array<{ type: 'text', text: string }>, isError: true }}
 */
export function toMcpErrorResult(err, toolName, context = {}) {
    const actor = context?.user?.email || context?.user?._id || context?.user?.id || null
    const { payload } = normalizeAndLogError(err, {
        channel: 'MCP',
        operation: toolName,
        actor: actor ? String(actor) : null,
        requestId: context?.requestId,
    })

    return {
        content: [{
            type: 'text',
            text: JSON.stringify(payload, null, 2),
        }],
        isError: true,
    }
}

/**
 * Envolve um handler de ferramenta MCP para converter qualquer exceção lançada em resultado MCP uniforme.
 *
 * @template TArgs, TResult
 * @param {string} toolName
 * @param {(args: TArgs, context?: object) => Promise<TResult>} handler
 * @returns {(args: TArgs, context?: object) => Promise<TResult | { content: Array<{ type: 'text', text: string }>, isError: true }>}
 */
export function withMcpErrorHandling(toolName, handler) {
    return async (args, context = {}) => {
        try {
            return await handler(args, context)
        } catch (err) {
            return toMcpErrorResult(err, toolName, context)
        }
    }
}
