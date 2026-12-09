const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function auditAuthenticationFailure({
  action,
  targetType,
  getTargetId,
  metadata,
}) {
  return function markAuthenticationFailure(request, _response, next) {
    const candidateId = getTargetId(request)
    request.auditAuthenticationFailure = {
      action,
      targetType,
      targetId: uuidPattern.test(candidateId ?? '') ? candidateId : null,
      metadata,
    }
    next()
  }
}
