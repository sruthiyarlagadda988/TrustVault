import { Router } from 'express'
import {
  revokeDocumentShare,
  updateSharePermission,
} from '../controllers/sharing-controller.js'
import { requireAuth } from '../middleware/require-auth.js'
import { requireCsrf } from '../middleware/require-csrf.js'
import { validateRequest } from '../middleware/validate-request.js'
import { auditAuthenticationFailure } from '../middleware/audit-authentication-failure.js'
import {
  revokeShareRequestSchema,
  shareIdRequestSchema,
} from '../validators/sharing-schemas.js'

export const shareRoutes = Router()

shareRoutes.patch(
  '/:shareId/permission',
  auditAuthenticationFailure({
    action: 'SHARE_MANAGEMENT_DENIED',
    targetType: 'SHARE',
    getTargetId: (request) => request.params.shareId,
    metadata: { operation: 'update_permission' },
  }),
  requireAuth,
  validateRequest(shareIdRequestSchema),
  requireCsrf,
  updateSharePermission,
)
shareRoutes.delete(
  '/:shareId',
  auditAuthenticationFailure({
    action: 'SHARE_MANAGEMENT_DENIED',
    targetType: 'SHARE',
    getTargetId: (request) => request.params.shareId,
    metadata: { operation: 'revoke_share' },
  }),
  requireAuth,
  validateRequest(revokeShareRequestSchema),
  requireCsrf,
  revokeDocumentShare,
)
