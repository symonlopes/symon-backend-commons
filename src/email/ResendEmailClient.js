import { DomainError, ValidationError } from '../errors/index.js'

const RESEND_API_URL = 'https://api.resend.com/emails'

/**
 * Cliente agnóstico para envio de e-mails transacionais via API do Resend.
 * Não acessa banco de dados, Redis ou variáveis de ambiente diretamente.
 */
export default class ResendEmailClient {
    /**
     * @param {{
     *   apiKey: string,
     *   defaultFrom?: string,
     *   fetchImpl?: typeof fetch,
     * }} options
     */
    constructor({ apiKey, defaultFrom = '', fetchImpl = fetch } = {}) {
        if (!apiKey || typeof apiKey !== 'string') {
            throw new DomainError('Chave de API do Resend não configurada.', {
                code: 'EMAIL_NOT_CONFIGURED',
            })
        }

        this.apiKey = apiKey.trim()
        this.defaultFrom = typeof defaultFrom === 'string' ? defaultFrom.trim() : ''
        this.fetchImpl = fetchImpl
    }

    /**
     * Envia um e-mail transacional via Resend.
     *
     * @param {{
     *   to: string | string[],
     *   subject: string,
     *   html?: string,
     *   text?: string,
     *   from?: string,
     *   replyTo?: string | string[],
     * }} params
     * @returns {Promise<{ id: string } & Record<string, unknown>>}
     */
    async send({ to, subject, html, text, from, replyTo } = {}) {
        const sender = (typeof from === 'string' ? from.trim() : '') || this.defaultFrom
        if (!sender) {
            throw new ValidationError('Remetente (from) é obrigatório para envio de e-mail.')
        }

        const recipients = Array.isArray(to)
            ? to.map((item) => String(item).trim()).filter(Boolean)
            : (typeof to === 'string' && to.trim() ? [to.trim()] : [])

        if (recipients.length === 0) {
            throw new ValidationError('Destinatário (to) é obrigatório para envio de e-mail.')
        }

        if (!subject || typeof subject !== 'string' || !subject.trim()) {
            throw new ValidationError('Assunto (subject) é obrigatório para envio de e-mail.')
        }

        if (!html && !text) {
            throw new ValidationError('Conteúdo (html ou text) é obrigatório para envio de e-mail.')
        }

        const payload = {
            from: sender,
            to: recipients,
            subject: subject.trim(),
            ...(html ? { html } : {}),
            ...(text ? { text } : {}),
            ...(replyTo ? { reply_to: replyTo } : {}),
        }

        const response = await this.fetchImpl(RESEND_API_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${this.apiKey}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
        })

        let data = null
        try {
            data = await response.json()
        } catch {
            data = null
        }

        if (!response.ok) {
            const detail = data?.message || data?.error || `HTTP ${response.status}`
            throw new DomainError(`Falha ao enviar e-mail via Resend: ${detail}`, {
                code: 'EMAIL_SEND_FAILED',
            })
        }

        return data || {}
    }
}
