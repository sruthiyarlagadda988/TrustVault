import { HttpError } from './error-handler.js'

export function requireAdmin(request, _response, next) {
  if (request.user?.role !== 'ADMIN') {
    next(new HttpError(403, 'ADMIN_REQUIRED', 'Administrator access is required.'))
    return
  }

  next()
}
