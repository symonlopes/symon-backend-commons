/**
 * Erro base de aplicação, agnóstico de transporte (REST, MCP, CLI, worker).
 */
export default class AppError extends Error {
    /**
     * @param {{ code?: string, title?: string, detail?: string, cause?: unknown }} [options]
     */
    constructor({ code = 'APPLICATION_ERROR', title = 'Erro na aplicação', detail, cause } = {}) {
        super(detail || title, cause ? { cause } : undefined)
        this.name = this.constructor.name
        this.code = code
        this.title = title
        this.detail = detail || this.message
    }
}
