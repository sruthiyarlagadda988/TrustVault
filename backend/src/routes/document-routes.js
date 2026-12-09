import { Router } from 'express'
import {
  createDocumentShare,
  listDocumentShares,
  listSharedWithMe,
} from '../controllers/sharing-controller.js'
import {
  deleteDocument,
  downloadDocument,
  listMyDocuments,
  uploadDocument,
  viewDocument,
} from '../controllers/document-controller.js'
import { requireAuth } from '../middleware/require-auth.js'
import { requireCsrf } from '../middleware/require-csrf.js'
import { receiveDocument } from '../middleware/receive-document.js'
import { auditAuthenticationFailure } from '../middleware/audit-authentication-failure.js'
import { validateRequest } from '../middleware/validate-request.js'
import {
  createShareRequestSchema,
  documentSharesRequestSchema,
} from '../validators/sharing-schemas.js'
import { deleteDocumentRequestSchema } from '../validators/document-schemas.js'

export const documentRoutes = Router()

documentRoutes.get('/shared-with-me', requireAuth, listSharedWithMe)
documentRoutes.get('/my-documents', requireAuth, listMyDocuments)
documentRoutes.delete(
  '/:documentId',
  auditAuthenticationFailure({
    action: 'SHARE_MANAGEMENT_DENIED',
    targetType: 'DOCUMENT',
    getTargetId: (request) => request.params.documentId,
    metadata: { operation: 'delete_document' },
  }),
  requireAuth,
  validateRequest(deleteDocumentRequestSchema),
  requireCsrf,
  deleteDocument,
)
documentRoutes.get(
  '/:documentId/shares',
  auditAuthenticationFailure({
    action: 'SHARE_MANAGEMENT_DENIED',
    targetType: 'DOCUMENT',
    getTargetId: (request) => request.params.documentId,
    metadata: { operation: 'list_shares' },
  }),
  requireAuth,
  validateRequest(documentSharesRequestSchema),
  listDocumentShares,
)
documentRoutes.post(
  '/:documentId/share',
  auditAuthenticationFailure({
    action: 'SHARE_MANAGEMENT_DENIED',
    targetType: 'DOCUMENT',
    getTargetId: (request) => request.params.documentId,
    metadata: { operation: 'create_share' },
  }),
  requireAuth,
  validateRequest(createShareRequestSchema),
  requireCsrf,
  createDocumentShare,
)
documentRoutes.get(
  '/:documentId/view',
  auditAuthenticationFailure({
    action: 'DOCUMENT_ACCESS_DENIED',
    targetType: 'DOCUMENT',
    getTargetId: (request) => request.params.documentId,
    metadata: { requestedAction: 'VIEW' },
  }),
  requireAuth,
  viewDocument,
)
documentRoutes.get(
  '/:documentId/download',
  auditAuthenticationFailure({
    action: 'DOCUMENT_ACCESS_DENIED',
    targetType: 'DOCUMENT',
    getTargetId: (request) => request.params.documentId,
    metadata: { requestedAction: 'DOWNLOAD' },
  }),
  requireAuth,
  downloadDocument,
)
documentRoutes.post(
  '/upload',
  requireAuth,
  requireCsrf,
  receiveDocument,
  uploadDocument,
)
