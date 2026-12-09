import connectPgSimple from 'connect-pg-simple'
import cors from 'cors'
import express from 'express'
import session from 'express-session'
import helmet from 'helmet'
import { config } from './config.js'
import { authRoutes } from './routes/auth-routes.js'
import { auditRoutes } from './routes/audit-routes.js'
import { documentRoutes } from './routes/document-routes.js'
import { shareRoutes } from './routes/share-routes.js'
import { pool } from './db/pool.js'
import { errorHandler, notFoundHandler } from './middleware/error-handler.js'

const PgSessionStore = connectPgSimple(session)
const sessionStore = new PgSessionStore({
  pool,
  tableName: 'sessions',
  createTableIfMissing: false,
})

export const app = express()

app.disable('x-powered-by')
if (config.trustProxyHops > 0) {
  app.set('trust proxy', config.trustProxyHops)
}
app.use(helmet())
app.use(cors({
  origin: config.frontendOrigin,
  credentials: true,
}))
app.use(express.json({ limit: '1mb' }))
app.use(session({
  name: config.sessionCookieName,
  store: sessionStore,
  secret: config.sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'lax',
    maxAge: 8 * 60 * 60 * 1000,
  },
}))

app.use('/api/auth', authRoutes)
app.use('/api/audit', auditRoutes)
app.use('/api/documents', documentRoutes)
app.use('/api/shares', shareRoutes)

app.get('/api/health', async (_request, response, next) => {
  try {
    await pool.query('SELECT 1')
    response.status(200).json({ status: 'ok', database: 'connected' })
  } catch (error) {
    next(error)
  }
})

app.use(notFoundHandler)
app.use(errorHandler)
