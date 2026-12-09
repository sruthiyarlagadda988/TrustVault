import 'dotenv/config'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const environmentSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  FRONTEND_ORIGIN: z.string().url(),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
})

const result = environmentSchema.safeParse(process.env)

if (!result.success) {
  const issues = result.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ')
  throw new Error(`Invalid environment configuration: ${issues}`)
}

export const config = {
  nodeEnv: result.data.NODE_ENV,
  port: result.data.PORT,
  trustProxyHops: result.data.TRUST_PROXY_HOPS,
  frontendOrigin: result.data.FRONTEND_ORIGIN,
  databaseUrl: result.data.DATABASE_URL,
  sessionSecret: result.data.SESSION_SECRET,
  sessionCookieName: 'trustvault.sid',
  privateStorageDirectory: fileURLToPath(new URL('../storage/', import.meta.url)),
}
