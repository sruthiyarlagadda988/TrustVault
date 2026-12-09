import { timingSafeEqual } from 'node:crypto'
import { HttpError } from './error-handler.js'

export function requireCsrf(request, _response, next) {
  const expected = request.session?.csrfToken
  const received = request.get('x-csrf-token')
  const expectedBuffer = typeof expected === 'string' ? Buffer.from(expected) : null
  const receivedBuffer = typeof received === 'string' ? Buffer.from(received) : null

  if (
    !expectedBuffer
    || !receivedBuffer
    || expectedBuffer.length !== receivedBuffer.length
    || !timingSafeEqual(expectedBuffer, receivedBuffer)
  ) {
    next(new HttpError(403, 'CSRF_INVALID', 'The security token is missing or invalid.'))
    return
  }

  next()
}
