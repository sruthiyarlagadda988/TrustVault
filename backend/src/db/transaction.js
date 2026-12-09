import { pool } from './pool.js'
import { logSafeError } from '../utils/safe-error-log.js'

export async function withTransaction(operation) {
  const client = await pool.connect()
  let transactionOpen = false

  try {
    await client.query('BEGIN')
    transactionOpen = true
    const result = await operation(client)
    await client.query('COMMIT')
    transactionOpen = false
    return result
  } catch (error) {
    if (transactionOpen) {
      try {
        await client.query('ROLLBACK')
      } catch (rollbackError) {
        logSafeError('Failed to roll back the database transaction', rollbackError)
      }
    }

    throw error
  } finally {
    client.release()
  }
}

export async function withReadOnlyRepeatableRead(operation) {
  const client = await pool.connect()
  let transactionOpen = false

  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    transactionOpen = true
    const result = await operation(client)
    await client.query('COMMIT')
    transactionOpen = false
    return result
  } catch (error) {
    if (transactionOpen) {
      try {
        await client.query('ROLLBACK')
      } catch (rollbackError) {
        logSafeError('Failed to roll back the read-only transaction', rollbackError)
      }
    }

    throw error
  } finally {
    client.release()
  }
}
