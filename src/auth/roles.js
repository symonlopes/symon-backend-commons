/**
 * Normaliza uma lista de roles para strings em maiúsculo sem duplicatas.
 * @param {unknown} roles
 * @returns {string[]}
 */
export function normalizeRoles(roles) {
    if (!Array.isArray(roles)) {
        return []
    }

    const normalized = roles
        .filter((role) => typeof role === 'string')
        .map((role) => role.trim().toUpperCase())
        .filter(Boolean)

    return [...new Set(normalized)]
}

/**
 * Verifica se o usuário possui determinada role.
 * @param {{ roles?: unknown } | null | undefined} user
 * @param {string} role
 * @returns {boolean}
 */
export function hasRole(user, role) {
    if (typeof role !== 'string' || !role.trim()) {
        return false
    }
    return normalizeRoles(user?.roles).includes(role.trim().toUpperCase())
}

/**
 * Verifica se o usuário possui ao menos uma das roles informadas.
 * @param {{ roles?: unknown } | null | undefined} user
 * @param {string[]} roles
 * @returns {boolean}
 */
export function hasAnyRole(user, roles) {
    const allowed = normalizeRoles(roles)
    if (allowed.length === 0) {
        return false
    }
    const userRoles = normalizeRoles(user?.roles)
    return allowed.some((role) => userRoles.includes(role))
}
