import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pool } from './pool.js'
import { logSafeError } from '../utils/safe-error-log.js'

const migrationsDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../migrations')
const migrationNamePattern = /^\d{3,}_[a-z0-9_]+\.sql$/

async function runMigrations() {
  const client = await pool.connect()

  try {
    await client.query('SELECT pg_advisory_lock($1)', [7_431_902])
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `)

    const files = (await readdir(migrationsDirectory))
      .filter((name) => migrationNamePattern.test(name))
      .sort()

    for (const name of files) {
      const sql = await readFile(path.join(migrationsDirectory, name), 'utf8')
      const checksum = createHash('sha256').update(sql).digest('hex')
      const existing = await client.query(
        'SELECT checksum FROM schema_migrations WHERE name = $1',
        [name],
      )

      if (existing.rowCount > 0) {
        if (existing.rows[0].checksum !== checksum) {
          throw new Error(`Applied migration has changed: ${name}`)
        }
        continue
      }

      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query(
          'INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)',
          [name, checksum],
        )
        await client.query('COMMIT')
        console.info(`Applied migration ${name}`)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }

    console.info('Database migrations are up to date.')
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [7_431_902])
    } finally {
      client.release()
      await pool.end()
    }
  }
}

runMigrations().catch((error) => {
  logSafeError('Database migration failed', error)
  process.exitCode = 1
})
