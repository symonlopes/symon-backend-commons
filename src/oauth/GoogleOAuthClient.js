import { createHash, randomBytes } from 'crypto'
import { DomainError, UnauthorizedError, ValidationError } from '../errors/index.js'

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo'
const DEFAULT_SCOPES = ['openid', 'email', 'profile']

/**
 * Gera par `state` e PKCE (`codeVerifier` + `codeChallenge` S256) para fluxos OAuth 2.0.
 * @returns {{ state: string, codeVerifier: string, codeChallenge: string }}
 */
export function createOAuthPkceState() {
    const state = randomBytes(24).toString('base64url')
    const codeVerifier = randomBytes(32).toString('base64url')
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url')

    return { state, codeVerifier, codeChallenge }
}

/**
 * Cliente OAuth 2.0 / OpenID Connect agnóstico para autenticação com Google.
 * Não acessa sessão, banco de dados, Redis ou variáveis de ambiente diretamente.
 */
export default class GoogleOAuthClient {
    /**
     * @param {{
     *   clientId: string,
     *   clientSecret: string,
     *   redirectUri: string,
     *   scopes?: string[],
     *   fetchImpl?: typeof fetch,
     * }} options
     */
    constructor({ clientId, clientSecret, redirectUri, scopes = DEFAULT_SCOPES, fetchImpl = fetch } = {}) {
        if (!clientId || !clientSecret || !redirectUri) {
            throw new DomainError('Credenciais OAuth do Google incompletas.', {
                code: 'OAUTH_NOT_CONFIGURED',
            })
        }

        this.clientId = String(clientId).trim()
        this.clientSecret = String(clientSecret).trim()
        this.redirectUri = String(redirectUri).trim()
        this.scopes = Array.isArray(scopes) && scopes.length > 0 ? scopes : DEFAULT_SCOPES
        this.fetch = fetchImpl
    }

    /**
     * Monta a URL de autorização do Google com suporte a `state` e PKCE (`S256`).
     * @param {{ state: string, codeChallenge: string, prompt?: string, accessType?: string }} params
     * @returns {string}
     */
    createAuthorizationUrl({ state, codeChallenge, prompt = 'select_account', accessType = 'online' }) {
        if (!state || !codeChallenge) {
            throw new ValidationError('Parâmetros state e codeChallenge são obrigatórios para iniciar o OAuth.')
        }

        const params = new URLSearchParams({
            client_id: this.clientId,
            redirect_uri: this.redirectUri,
            response_type: 'code',
            scope: this.scopes.join(' '),
            state,
            code_challenge: codeChallenge,
            code_challenge_method: 'S256',
            access_type: accessType,
        })

        if (prompt) {
            params.set('prompt', prompt)
        }

        return `${GOOGLE_AUTH_URL}?${params.toString()}`
    }

    /**
     * Troca o authorization `code` por tokens OAuth no endpoint do Google.
     * @param {{ code: string, codeVerifier: string }} params
     */
    async exchangeCode({ code, codeVerifier }) {
        if (!code || !codeVerifier) {
            throw new ValidationError('Código de autorização OAuth inválido ou ausente.')
        }

        const body = new URLSearchParams({
            code,
            client_id: this.clientId,
            client_secret: this.clientSecret,
            redirect_uri: this.redirectUri,
            grant_type: 'authorization_code',
            code_verifier: codeVerifier,
        })

        const response = await this.fetch(GOOGLE_TOKEN_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                Accept: 'application/json',
            },
            body: body.toString(),
        })

        const data = await response.json().catch(() => ({}))

        if (!response.ok || !data.access_token) {
            throw new UnauthorizedError('Não foi possível validar a autenticação com o Google.', {
                cause: data?.error_description || data?.error || `HTTP ${response.status}`,
            })
        }

        return {
            accessToken: data.access_token,
            idToken: data.id_token || null,
            tokenType: data.token_type || 'Bearer',
            expiresIn: data.expires_in || null,
            scope: data.scope || '',
        }
    }

    /**
     * Obtém e valida o perfil do usuário autenticado no endpoint OIDC `userinfo`.
     * @param {string} accessToken
     * @returns {Promise<{
     *   provider: 'google',
     *   providerId: string,
     *   email: string,
     *   emailVerified: boolean,
     *   name: string,
     *   picture: string | null,
     * }>}
     */
    async getUserProfile(accessToken) {
        if (!accessToken) {
            throw new UnauthorizedError('Token de acesso do Google ausente.')
        }

        const response = await this.fetch(GOOGLE_USERINFO_URL, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                Accept: 'application/json',
            },
        })

        const data = await response.json().catch(() => ({}))

        if (!response.ok || !data.sub || !data.email) {
            throw new UnauthorizedError('Não foi possível obter os dados da sua conta Google.', {
                cause: data?.error_description || data?.error || `HTTP ${response.status}`,
            })
        }

        if (data.email_verified !== true) {
            throw new UnauthorizedError('Sua conta Google precisa estar com o e-mail verificado.')
        }

        return {
            provider: 'google',
            providerId: String(data.sub),
            email: String(data.email).trim().toLowerCase(),
            emailVerified: true,
            name: typeof data.name === 'string' ? data.name.trim() : '',
            picture: typeof data.picture === 'string' ? data.picture : null,
        }
    }

    /**
     * Fluxo completo de callback: troca `code` por token e retorna o perfil normalizado.
     * @param {{ code: string, codeVerifier: string }} params
     */
    async authenticateCallback({ code, codeVerifier }) {
        const tokens = await this.exchangeCode({ code, codeVerifier })
        return this.getUserProfile(tokens.accessToken)
    }
}
