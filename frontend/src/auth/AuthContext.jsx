import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AuthContext } from './auth-context.js'
import { apiRequest, bootstrapAuthentication } from './api.js'

export function AuthProvider({ children }) {
  const [status, setStatus] = useState('loading')
  const [user, setUser] = useState(null)
  const [csrfToken, setCsrfToken] = useState(null)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [csrfRecoveryError, setCsrfRecoveryError] = useState('')
  const [loadError, setLoadError] = useState('')
  const csrfTokenRef = useRef(null)
  const csrfRefreshPromise = useRef(null)
  const sessionRecoveryStarted = useRef(false)

  const updateCsrfToken = useCallback((token) => {
    csrfTokenRef.current = token
    setCsrfToken(token)
  }, [])

  const refreshCsrfToken = useCallback(() => {
    if (!csrfRefreshPromise.current) {
      setCsrfRecoveryError('')
      const refreshPromise = apiRequest('/api/auth/csrf')
        .then((result) => {
          updateCsrfToken(result.csrfToken)
          setCsrfRecoveryError('')
          return result.csrfToken
        })
        .catch(() => {
          const message = 'TrustVault could not renew your security token. Check your connection and try again.'
          setCsrfRecoveryError(message)
          throw new Error(message)
        })
        .finally(() => {
          csrfRefreshPromise.current = null
        })

      csrfRefreshPromise.current = refreshPromise
    }

    return csrfRefreshPromise.current
  }, [updateCsrfToken])

  const initialize = useCallback(async () => {
    try {
      const result = await bootstrapAuthentication()
      updateCsrfToken(result.csrfToken)
      setUser(result.user)
      setStatus('ready')
    } catch {
      setLoadError('TrustVault could not connect to the authentication service. Try again.')
      setStatus('error')
    }
  }, [updateCsrfToken])

  useEffect(() => {
    function handleSessionExpired() {
      if (sessionRecoveryStarted.current) {
        return
      }

      sessionRecoveryStarted.current = true
      setUser(null)
      updateCsrfToken(null)
      setSessionExpired(true)
      void refreshCsrfToken().catch(() => {})
    }

    window.addEventListener('trustvault:session-expired', handleSessionExpired)
    return () => {
      window.removeEventListener('trustvault:session-expired', handleSessionExpired)
    }
  }, [refreshCsrfToken, updateCsrfToken])

  useEffect(() => {
    let active = true

    async function loadAuthentication() {
      try {
        const result = await bootstrapAuthentication()
        if (active) {
          updateCsrfToken(result.csrfToken)
          setUser(result.user)
          setStatus('ready')
        }
      } catch {
        if (active) {
          setLoadError('TrustVault could not connect to the authentication service. Try again.')
          setStatus('error')
        }
      }
    }

    void loadAuthentication()
    return () => {
      active = false
    }
  }, [updateCsrfToken])

  const register = useCallback(async (account) => {
    const token = csrfTokenRef.current ?? await refreshCsrfToken()
    return apiRequest('/api/auth/register', {
      method: 'POST',
      body: account,
      csrfToken: token,
    })
  }, [refreshCsrfToken])

  const login = useCallback(async (credentials) => {
    const token = csrfTokenRef.current ?? await refreshCsrfToken()
    const result = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: credentials,
      csrfToken: token,
    })
    setUser(result.user)
    updateCsrfToken(result.csrfToken)
    setSessionExpired(false)
    sessionRecoveryStarted.current = false
    setCsrfRecoveryError('')
    return result.user
  }, [refreshCsrfToken, updateCsrfToken])

  const logout = useCallback(async () => {
    await apiRequest('/api/auth/logout', {
      method: 'POST',
      csrfToken,
      notifyUnauthorized: true,
    })
    setUser(null)
    updateCsrfToken(null)
    setSessionExpired(false)
    sessionRecoveryStarted.current = true
    const result = await apiRequest('/api/auth/csrf')
    updateCsrfToken(result.csrfToken)
  }, [csrfToken, updateCsrfToken])

  const value = useMemo(() => ({
    status,
    user,
    csrfToken,
    sessionExpired,
    csrfRecoveryError,
    loadError,
    initialize,
    register,
    login,
    logout,
  }), [
    status,
    user,
    csrfToken,
    sessionExpired,
    csrfRecoveryError,
    loadError,
    initialize,
    register,
    login,
    logout,
  ])

  if (status === 'loading') {
    return <div className="auth-loading" role="status">Loading your secure workspace…</div>
  }

  if (status === 'error') {
    return (
      <main className="auth-loading auth-load-error" role="alert">
        <p>{loadError}</p>
        <button
          className="primary-button"
          onClick={() => {
            setStatus('loading')
            setLoadError('')
            void initialize()
          }}
          type="button"
        >
          Try again
        </button>
      </main>
    )
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
