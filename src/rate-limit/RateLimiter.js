/**
 * Script Lua atômico para controle de janela fixa + banimento temporário no Redis.
 *
 * KEYS[1]: chave do contador da janela
 * KEYS[2]: chave de banimento temporário
 * ARGV[1]: maxRequests (inteiro > 0)
 * ARGV[2]: windowSeconds (inteiro > 0)
 * ARGV[3]: banSeconds (inteiro >= 0; 0 desativa banimento)
 *
 * Retorno: { allowed (1|0), banned (1|0), remaining, retryAfterSeconds }
 */
const CONSUME_LUA_SCRIPT = `
local counterKey = KEYS[1]
local banKey = KEYS[2]
local maxRequests = tonumber(ARGV[1])
local windowSeconds = tonumber(ARGV[2])
local banSeconds = tonumber(ARGV[3])

if banSeconds > 0 then
    local banTtl = redis.call('TTL', banKey)
    if banTtl > 0 then
        return { 0, 1, 0, banTtl }
    end
end

local count = redis.call('INCR', counterKey)
if count == 1 then
    redis.call('EXPIRE', counterKey, windowSeconds)
end

if count > maxRequests then
    if banSeconds > 0 then
        redis.call('SET', banKey, '1', 'EX', banSeconds)
        redis.call('DEL', counterKey)
        return { 0, 1, 0, banSeconds }
    end

    local windowTtl = redis.call('TTL', counterKey)
    if windowTtl < 0 then
        redis.call('EXPIRE', counterKey, windowSeconds)
        windowTtl = windowSeconds
    end
    return { 0, 0, 0, windowTtl }
end

local remaining = maxRequests - count
return { 1, 0, remaining, 0 }
`

function assertPositiveInt(value, fieldName) {
    if (!Number.isInteger(value) || value <= 0) {
        throw new Error(`RateLimiter requer "${fieldName}" como inteiro positivo.`)
    }
}

function assertNonNegativeInt(value, fieldName) {
    if (!Number.isInteger(value) || value < 0) {
        throw new Error(`RateLimiter requer "${fieldName}" como inteiro maior ou igual a zero.`)
    }
}

function assertNonEmptyString(value, fieldName) {
    if (!value || typeof value !== 'string' || !value.trim()) {
        throw new Error(`RateLimiter requer "${fieldName}" como string não vazia.`)
    }
}

/**
 * Rate limiter agnóstico baseado em Redis com suporte a janela fixa e banimento temporário.
 */
export default class RateLimiter {
    /**
     * @param {{
     *   getClient: () => import('redis').RedisClientType,
     *   prefix?: string,
     *   failOpen?: boolean
     * }} options
     */
    constructor({ getClient, prefix = 'rl:', failOpen = true } = {}) {
        if (typeof getClient !== 'function') {
            throw new Error('RateLimiter requer função "getClient" na instanciação.')
        }
        if (typeof prefix !== 'string') {
            throw new Error('RateLimiter requer "prefix" como string.')
        }

        this.getClient = getClient
        this.prefix = prefix
        this.failOpen = Boolean(failOpen)
    }

    /**
     * @param {string} scope
     * @param {string} key
     * @returns {{ counterKey: string, banKey: string }}
     */
    #buildKeys(scope, key) {
        return {
            counterKey: `${this.prefix}${scope}:cnt:${key}`,
            banKey: `${this.prefix}${scope}:ban:${key}`,
        }
    }

    /**
     * Consome 1 tentativa para o par (scope, key) e retorna o estado atual do limite.
     *
     * @param {{
     *   scope: string,
     *   key: string,
     *   maxRequests: number,
     *   windowSeconds: number,
     *   banSeconds?: number
     * }} params
     * @returns {Promise<{
     *   allowed: boolean,
     *   banned: boolean,
     *   remaining: number,
     *   retryAfterSeconds: number,
     *   bypassed: boolean
     * }>}
     */
    async consume({ scope, key, maxRequests, windowSeconds, banSeconds = 0 }) {
        assertNonEmptyString(scope, 'scope')
        assertNonEmptyString(key, 'key')
        assertPositiveInt(maxRequests, 'maxRequests')
        assertPositiveInt(windowSeconds, 'windowSeconds')
        assertNonNegativeInt(banSeconds, 'banSeconds')

        const { counterKey, banKey } = this.#buildKeys(scope, key)

        try {
            const client = this.getClient()
            const [allowed, banned, remaining, retryAfterSeconds] = await client.eval(CONSUME_LUA_SCRIPT, {
                keys: [counterKey, banKey],
                arguments: [String(maxRequests), String(windowSeconds), String(banSeconds)],
            })

            return {
                allowed: allowed === 1,
                banned: banned === 1,
                remaining: Number(remaining) || 0,
                retryAfterSeconds: Number(retryAfterSeconds) || 0,
                bypassed: false,
            }
        } catch (err) {
            console.error(`[${new Date().toISOString()}] RATE_LIMIT_REDIS_ERROR | scope: ${scope} | status: FALHA | detalhe: ${err.message}`)
            if (this.failOpen) {
                return {
                    allowed: true,
                    banned: false,
                    remaining: maxRequests,
                    retryAfterSeconds: 0,
                    bypassed: true,
                }
            }
            throw err
        }
    }

    /**
     * Remove o contador e eventual banimento de um par (scope, key).
     *
     * @param {{ scope: string, key: string }} params
     */
    async reset({ scope, key }) {
        assertNonEmptyString(scope, 'scope')
        assertNonEmptyString(key, 'key')

        const { counterKey, banKey } = this.#buildKeys(scope, key)
        const client = this.getClient()
        await client.del([counterKey, banKey])
    }
}
