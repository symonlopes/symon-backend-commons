import { createClient } from 'redis'

/**
 * Mascara credenciais na URL do Redis antes de registrar em logs.
 */
function maskRedisUrl(rawUrl) {
    try {
        const parsed = new URL(rawUrl)
        if (parsed.password) parsed.password = '****'
        if (parsed.username) parsed.username = '****'
        return parsed.toString()
    } catch {
        return rawUrl.replace(/\/\/[^@]+@/, '//****@')
    }
}

/**
 * Gerenciador de conexão Redis (node-redis) agnóstico de projeto.
 * Recebe a URL e opções na instanciação.
 */
export default class RedisClient {
    /**
     * @param {{ url: string, clientOptions?: import('redis').RedisClientOptions }} options
     */
    constructor({ url, clientOptions = {} } = {}) {
        if (!url || typeof url !== 'string') {
            throw new Error('RedisClient requer "url" válida na instanciação.')
        }

        this.url = url
        this.safeUrl = maskRedisUrl(url)
        this.clientOptions = clientOptions

        /** @type {import('redis').RedisClientType | null} */
        this.client = null
    }

    /**
     * Conecta ao Redis de forma idempotente.
     * @returns {Promise<import('redis').RedisClientType>}
     */
    async connect() {
        if (this.client) {
            return this.client
        }

        const client = createClient({ ...this.clientOptions, url: this.url })
        client.on('error', (err) => {
            console.error(`[${new Date().toISOString()}] REDIS_ERRO | url: ${this.safeUrl} | status: FALHA | detalhe: ${err.message}`)
        })

        await client.connect()
        this.client = client
        console.log(`[${new Date().toISOString()}] REDIS_CONECTADO | url: ${this.safeUrl} | status: SUCESSO`)
        return this.client
    }

    /**
     * @returns {import('redis').RedisClientType}
     */
    getClient() {
        if (!this.client) {
            throw new Error('Redis não está conectado. Chame connect() primeiro.')
        }
        return this.client
    }

    /**
     * Encerra a conexão com o Redis.
     */
    async close() {
        if (!this.client) return
        const current = this.client
        this.client = null
        if (current.isOpen) {
            await current.quit()
        }
    }
}
