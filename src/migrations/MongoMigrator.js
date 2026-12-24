import { readdir } from 'fs/promises'
import { join } from 'path'
import { pathToFileURL } from 'url'

const MIGRATION_FILE_REGEX = /^(\d+)_(.+)\.mjs$/
const LOCK_ID = 'migration_runner'
const DEFAULT_LOCK_TTL_MS = 60_000
const LOCK_RETRY_DELAY_MS = 500
const LOCK_MAX_ATTEMPTS = 10

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Executor sequencial de migrations para MongoDB agnóstico de projeto.
 * Controla histórico em coleção própria e evita corrida entre instâncias via lock no MongoDB.
 */
export default class MongoMigrator {
    /**
     * @param {{
     *   db: import('mongodb').Db,
     *   client?: import('mongodb').MongoClient,
     *   migrationsDir: string,
     *   collectionName?: string,
     *   lockCollectionName?: string,
     *   lockTtlMs?: number,
     * }} options
     */
    constructor({
        db,
        client = null,
        migrationsDir,
        collectionName = '_migrations',
        lockCollectionName = '_migrations_lock',
        lockTtlMs = DEFAULT_LOCK_TTL_MS,
    } = {}) {
        if (!db || typeof db.collection !== 'function') {
            throw new Error('MongoMigrator requer uma instância válida de "db" do MongoDB.')
        }
        if (!migrationsDir || typeof migrationsDir !== 'string') {
            throw new Error('MongoMigrator requer "migrationsDir" válido.')
        }

        this.db = db
        this.client = client
        this.migrationsDir = migrationsDir
        this.collectionName = collectionName
        this.lockCollectionName = lockCollectionName
        this.lockTtlMs = lockTtlMs
    }

    /**
     * Lê e ordena numericamente os arquivos `.mjs` em `migrationsDir`.
     * @returns {Promise<Array<{ filename: string, version: number, name: string, fullPath: string }>>}
     */
    async loadMigrationFiles() {
        let entries
        try {
            entries = await readdir(this.migrationsDir, { withFileTypes: true })
        } catch (err) {
            if (err.code === 'ENOENT') {
                return []
            }
            throw err
        }

        const migrations = []
        const seenVersions = new Set()

        for (const entry of entries) {
            if (!entry.isFile()) continue
            const match = MIGRATION_FILE_REGEX.exec(entry.name)
            if (!match) continue

            const version = Number(match[1])
            const name = match[2]

            if (seenVersions.has(version)) {
                throw new Error(`Versão de migration duplicada encontrada: ${version} (${entry.name}).`)
            }
            seenVersions.add(version)

            migrations.push({
                filename: entry.name,
                version,
                name,
                fullPath: join(this.migrationsDir, entry.name),
            })
        }

        return migrations.sort((a, b) => a.version - b.version)
    }

    /**
     * @returns {Promise<Set<string>>}
     */
    async getAppliedSet() {
        const docs = await this.db
            .collection(this.collectionName)
            .find({}, { projection: { _id: 1 } })
            .toArray()

        return new Set(docs.map((doc) => String(doc._id)))
    }

    async acquireLock() {
        const lockCol = this.db.collection(this.lockCollectionName)
        await lockCol.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'ttl_migrations_lock' })

        for (let attempt = 1; attempt <= LOCK_MAX_ATTEMPTS; attempt += 1) {
            try {
                const now = new Date()
                await lockCol.insertOne({
                    _id: LOCK_ID,
                    acquiredAt: now,
                    expiresAt: new Date(now.getTime() + this.lockTtlMs),
                })
                return
            } catch (err) {
                if (err.code !== 11000) {
                    throw err
                }
                if (attempt < LOCK_MAX_ATTEMPTS) {
                    await delay(LOCK_RETRY_DELAY_MS)
                }
            }
        }

        throw new Error('Não foi possível obter lock para executar migrations no MongoDB.')
    }

    async releaseLock() {
        try {
            await this.db.collection(this.lockCollectionName).deleteOne({ _id: LOCK_ID })
        } catch (err) {
            console.error(`[${new Date().toISOString()}] MIGRATION_LOCK_LIBERAR | status: FALHA | detalhe: ${err.message}`)
        }
    }

    /**
     * Executa sequencialmente todas as migrations pendentes.
     * @returns {Promise<{ applied: string[], skipped: number }>}
     */
    async run() {
        const files = await this.loadMigrationFiles()
        if (files.length === 0) {
            return { applied: [], skipped: 0 }
        }

        const initialApplied = await this.getAppliedSet()
        const initialPending = files.filter((file) => !initialApplied.has(file.filename))
        if (initialPending.length === 0) {
            return { applied: [], skipped: files.length }
        }

        await this.acquireLock()
        try {
            const appliedSet = await this.getAppliedSet()
            const pending = files.filter((file) => !appliedSet.has(file.filename))
            const applied = []

            for (const file of pending) {
                const moduleUrl = pathToFileURL(file.fullPath).href
                const migration = await import(moduleUrl)

                if (typeof migration.up !== 'function') {
                    throw new Error(`Migration "${file.filename}" deve exportar uma função "up({ db, client })".`)
                }

                const startedAt = Date.now()
                await migration.up({ db: this.db, client: this.client })
                const durationMs = Date.now() - startedAt

                await this.db.collection(this.collectionName).insertOne({
                    _id: file.filename,
                    version: file.version,
                    name: file.name,
                    appliedAt: new Date(),
                    durationMs,
                })

                applied.push(file.filename)
                console.log(`[${new Date().toISOString()}] MIGRATION_APLICADA | arquivo: ${file.filename} | duracaoMs: ${durationMs} | status: SUCESSO`)
            }

            return {
                applied,
                skipped: files.length - applied.length,
            }
        } finally {
            await this.releaseLock()
        }
    }
}
