class AuthApiError extends Error {
  constructor(error, status) {
    super(error?.message ?? 'The request could not be completed.')
    this.name = 'AuthApiError'
    this.status = status
    this.code = error?.code
    this.details = error?.details ?? []
  }
}

export async function apiRequest(
  path,
  { method = 'GET', body, csrfToken, notifyUnauthorized } = {},
) {
  const headers = {}
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (csrfToken) {
    headers['X-CSRF-Token'] = csrfToken
  }

  const response = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const payload = response.status === 204 ? null : await response.json()

  if (!response.ok) {
    if (
      response.status === 401
      && (notifyUnauthorized ?? !path.startsWith('/api/auth/'))
    ) {
      notifySessionExpired()
    }
    throw new AuthApiError(payload?.error, response.status)
  }

  return payload
}

export function notifySessionExpired() {
  window.dispatchEvent(new Event('trustvault:session-expired'))
}

let bootstrapPromise

export function bootstrapAuthentication() {
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      const csrfResponse = await apiRequest('/api/auth/csrf')
      try {
        const sessionResponse = await apiRequest('/api/auth/me')
        return {
          csrfToken: sessionResponse.csrfToken,
          user: sessionResponse.user,
        }
      } catch (error) {
        if (error.status !== 401) {
          throw error
        }

        return { csrfToken: csrfResponse.csrfToken, user: null }
      }
    })().catch((error) => {
      bootstrapPromise = undefined
      throw error
    })
  }

  return bootstrapPromise
}
