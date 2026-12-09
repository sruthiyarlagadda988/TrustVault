import pg from 'pg'
import { config } from '../config.js'
import { logSafeError } from '../utils/safe-error-log.js'

const { Pool } = pg

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: config.nodeEnv === 'test' ? 30_000 : 5_000,
})

pool.on('error', (error) => {
  logSafeError('Unexpected PostgreSQL pool error', error)
})
