import { Router } from 'express'
import {
  listAuditEvents,
  verifyAuditIntegrity,
} from '../controllers/audit-controller.js'
import { requireAdmin } from '../middleware/require-admin.js'
import { requireAuth } from '../middleware/require-auth.js'
import { validateRequest } from '../middleware/validate-request.js'
import { auditRequestSchema } from '../validators/audit-schemas.js'

export const auditRoutes = Router()

auditRoutes.get('/verify', requireAuth, requireAdmin, verifyAuditIntegrity)
auditRoutes.get(
  '/',
  requireAuth,
  validateRequest(auditRequestSchema),
  listAuditEvents,
)
