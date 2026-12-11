import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { DigitalFortressBackground } from '../components/DigitalFortressBackground.jsx'
import { useAuth } from './auth-context.js'

function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 32 32" fill="none">
        <path d="M16 3.5 26 7v7.3c0 6.4-4.1 11.6-10 14.2C10.1 25.9 6 20.7 6 14.3V7l10-3.5Z" />
        <path d="m12 15.7 2.5 2.5 5.7-6" />
      </svg>
    </span>
  )
}

function FieldError({ id, message }) {
  if (!message) {
    return null
  }

  return <span className="field-error" id={id} role="alert">{message}</span>
}

export function AuthPage({ mode }) {
  const isRegister = mode === 'register'
  const { csrfRecoveryError, login, register } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})

  async function handleSubmit(event) {
    event.preventDefault()
    setIsSubmitting(true)
    setFormError('')
    setFieldErrors({})

    const values = new FormData(event.currentTarget)
    const email = values.get('email')
    const password = values.get('password')

    try {
      if (isRegister) {
        await register({
          fullName: values.get('fullName'),
          email,
          password,
          confirmPassword: values.get('confirmPassword'),
        })
        navigate('/login', {
          replace: true,
          state: { notice: 'Your account was created. Sign in to continue.' },
        })
        return
      }

      await login({ email, password })
      navigate('/', { replace: true })
    } catch (error) {
      const errors = Object.fromEntries(
        (error.details ?? []).map(({ path, message }) => [
          path.replace(/^body\./, ''),
          message,
        ]),
      )
      setFieldErrors(errors)
      if (Object.keys(errors).length === 0) {
        setFormError(error.message)
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="auth-page">
      <DigitalFortressBackground />
      <Link className="brand auth-brand" to="/" aria-label="TrustVault home">
        <BrandMark />
        <span>Trust<span className="brand-accent">Vault</span></span>
      </Link>
      <section className="auth-card" aria-labelledby="auth-heading">
        <div className="auth-symbol" aria-hidden="true"><BrandMark /></div>
        <div className="eyebrow">SECURE WORKSPACE</div>
        <h1 id="auth-heading">{isRegister ? 'Create your account' : 'Welcome back'}</h1>
        <p className="auth-description">
          {isRegister
            ? 'Create an account to manage your private documents.'
            : 'Sign in to continue to your private workspace.'}
        </p>

        {location.state?.notice && (
          <div className="form-message success-message" role="status">
            {location.state.notice}
          </div>
        )}
        {csrfRecoveryError && !formError && (
          <div className="form-message error-message" role="alert">
            {csrfRecoveryError}
          </div>
        )}
        {formError && <div className="form-message error-message" role="alert">{formError}</div>}

        <form onSubmit={handleSubmit} noValidate>
          {isRegister && (
            <div className="form-field">
              <label htmlFor="fullName"><span>Full name</span></label>
              <input
                autoComplete="name"
                id="fullName"
                maxLength={120}
                name="fullName"
                required
                aria-invalid={Boolean(fieldErrors.fullName)}
                aria-describedby={fieldErrors.fullName ? 'fullName-error' : undefined}
              />
              <FieldError id="fullName-error" message={fieldErrors.fullName} />
            </div>
          )}

          <div className="form-field">
            <label htmlFor="email"><span>Email address</span></label>
            <input
              autoComplete="email"
              id="email"
              maxLength={254}
              name="email"
              required
              type="email"
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'email-error' : undefined}
            />
            <FieldError id="email-error" message={fieldErrors.email} />
          </div>

          <div className="form-field">
            <label htmlFor="password"><span>Password</span></label>
            <input
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              id="password"
              maxLength={128}
              minLength={isRegister ? 6 : undefined}
              name="password"
              required
              type="password"
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={[
                ...(isRegister ? ['password-hint'] : []),
                ...(fieldErrors.password ? ['password-error'] : []),
              ].join(' ') || undefined}
            />
            {isRegister && (
              <span className="field-hint" id="password-hint">
                Password must be at least 6 characters. Maximum 128 characters.
              </span>
            )}
            <FieldError id="password-error" message={fieldErrors.password} />
          </div>

          {isRegister && (
            <div className="form-field">
              <label htmlFor="confirmPassword"><span>Confirm password</span></label>
              <input
                autoComplete="new-password"
                id="confirmPassword"
                maxLength={128}
                name="confirmPassword"
                required
                type="password"
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                aria-describedby={fieldErrors.confirmPassword ? 'confirmPassword-error' : undefined}
              />
              <FieldError
                id="confirmPassword-error"
                message={fieldErrors.confirmPassword}
              />
            </div>
          )}

          <button className="primary-button" disabled={isSubmitting} type="submit">
            {isSubmitting
              ? (isRegister ? 'Creating account…' : 'Signing in…')
              : (isRegister ? 'Create account' : 'Sign in')}
          </button>
        </form>

        <p className="auth-switch">
          {isRegister ? 'Already have an account?' : 'New to TrustVault?'}{' '}
          <Link to={isRegister ? '/login' : '/register'}>
            {isRegister ? 'Sign in' : 'Create an account'}
          </Link>
        </p>
      </section>
      <p className="auth-footnote">Private documents. Clear permissions. Your control.</p>
    </main>
  )
}
