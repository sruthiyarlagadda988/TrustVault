import { z } from 'zod'

const auditActions = [
  'USER_REGISTERED',
  'REGISTRATION_FAILED',
  'LOGIN_SUCCESS',
  'LOGIN_FAILURE',
  'LOGIN_RATE_LIMITED',
  'LOGOUT_SUCCESS',
  'DOCUMENT_UPLOAD',
  'DOCUMENT_DELETED',
  'DOCUMENT_VIEW',
  'DOCUMENT_DOWNLOAD',
  'DOCUMENT_SHARE_CREATED',
  'DOCUMENT_PERMISSION_UPDATED',
  'DOCUMENT_ACCESS_REVOKED',
  'DOCUMENT_ACCESS_DENIED',
  'SHARE_MANAGEMENT_DENIED',
]

export const auditRequestSchema = z.object({
  params: z.object({}).strict(),
  query: z.object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    documentId: z.string().uuid().optional(),
    action: z.enum(auditActions).optional(),
  }).strict(),
  body: z.object({}).strict().optional(),
}).strict()
