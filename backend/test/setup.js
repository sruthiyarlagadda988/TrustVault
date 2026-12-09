import { randomBytes } from 'node:crypto'

process.env.NODE_ENV ??= 'test'
process.env.FRONTEND_ORIGIN ??= 'http://localhost:5173'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://localhost/trustvault_test'
process.env.SESSION_SECRET ??= randomBytes(32).toString('hex')
