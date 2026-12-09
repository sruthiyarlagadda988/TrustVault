import { apiRequest } from '../auth/api.js'

export function getAuditEvents({ page = 1, limit = 25, documentId, action }) {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) })
  if (documentId) query.set('documentId', documentId)
  if (action) query.set('action', action)

  return apiRequest(`/api/audit?${query.toString()}`)
}

export function verifyAuditIntegrity() {
  return apiRequest('/api/audit/verify')
}
