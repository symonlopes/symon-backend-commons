import { MongoClient } from 'mongodb'

/**
 * Gerenciador de conexão MongoDB agnóstico de projeto.
 * Recebe as credenciais/configurações na instanciação.
 */
export default class MongoDatabase {
    /**
     * @param {{ url: string, dbName: string, clientOptions?: import('mongodb').MongoClientOptions }} options
     */
    constructor({ url, dbName, clientOptions = {} } = {}) {
        if (!url || typeof url !== 'string') {
            throw new Error('MongoDatabase requer "url" válida na instanciação.')
        }
        if (!dbName || typeof dbName !== 'string') {
            throw new Error('MongoDatabase requer "dbName" válido na instanciação.')
        }

        this.url = url
        this.dbName = dbName
        this.clientOptions = clientOptions

        /** @type {MongoClient | null} */
        this.client = null

        /** @type {import('mongodb').Db | null} */
        this.db = null
    }

    /**
     * Conecta ao MongoDB de forma idempotente.
     * @returns {Promise<import('mongodb').Db>}
     */
    async connect() {
        if (this.db) {
            return this.db
        }

        const client = new MongoClient(this.url, this.clientOptions)
        await client.connect()

        this.client = client
        this.db = client.db(this.dbName)
        console.log(`[${new Date().toISOString()}] MONGODB_CONECTADO | db: ${this.dbName} | status: SUCESSO`)
        return this.db
    }

    /**
     * @returns {import('mongodb').Db}
     */
    getDb() {
        if (!this.db) {
            throw new Error('MongoDB não está conectado. Chame connect() primeiro.')
        }
        return this.db
    }

    /**
     * @returns {MongoClient}
     */
    getClient() {
        if (!this.client) {
            throw new Error('MongoDB não está conectado. Chame connect() primeiro.')
        }
        return this.client
    }

    /**
     * Encerra o pool de conexões do client.
     */
    async close() {
        if (!this.client) return
        const current = this.client
        this.client = null
        this.db = null
        await current.close()
    }
}
