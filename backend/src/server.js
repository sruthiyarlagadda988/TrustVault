import { app } from './app.js'
import { config } from './config.js'
import { pool } from './db/pool.js'
import { logSafeError } from './utils/safe-error-log.js'

const server = app.listen(config.port, () => {
  console.info(`TrustVault API listening on port ${config.port}`)
})

function shutDown(signal) {
  console.info(`${signal} received; closing the HTTP server.`)
  server.close(async (error) => {
    if (error) {
      logSafeError('Failed to close the HTTP server cleanly', error)
      process.exitCode = 1
    }

    try {
      await pool.end()
    } catch (shutdownError) {
      logSafeError('Failed to close the PostgreSQL pool cleanly', shutdownError)
      process.exitCode = 1
    }
  })
}

process.on('SIGINT', () => shutDown('SIGINT'))
process.on('SIGTERM', () => shutDown('SIGTERM'))
