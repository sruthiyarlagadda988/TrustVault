import { useEffect, useState } from 'react'
import { useAuth } from '../auth/auth-context.js'
import { getAuditEvents, verifyAuditIntegrity } from './api.js'

const auditActions = [
  'USER_REGISTERED',
  'REGISTRATION_FAILED',
  'LOGIN_SUCCESS',
  'LOGIN_FAILURE',
  'LOGIN_RATE_LIMITED',
  'LOGOUT_SUCCESS',
  'DOCUMENT_UPLOAD',
  'DOCUMENT_DELETED',
  'DOCUMENT_VIEW',
  'DOCUMENT_DOWNLOAD',
  'DOCUMENT_SHARE_CREATED',
  'DOCUMENT_PERMISSION_UPDATED',
  'DOCUMENT_ACCESS_REVOKED',
  'DOCUMENT_ACCESS_DENIED',
  'SHARE_MANAGEMENT_DENIED',
]

function formatTimestamp(value) {
  return new Date(value).toLocaleString()
}

function formatDetailLabel(value) {
  return value
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (character) => character.toUpperCase())
}

function getVerificationStatus(event, verification) {
  if (!verification) {
    return 'Not checked'
  }
  if (!verification.valid) {
    return 'Chain issue found'
  }
  if (
    verification.latestSequence === null
    || BigInt(event.sequence) > BigInt(verification.latestSequence)
  ) {
    return 'Not included in check'
  }
  return 'Verified'
}

function AuditDetails({ details }) {
  const entries = Object.entries(details)
  if (entries.length === 0) {
    return <span className="audit-muted">No additional details</span>
  }

  return (
    <dl className="audit-details">
      {entries.map(([key, value]) => (
        <div key={key}>
          <dt>{formatDetailLabel(key)}</dt>
          <dd>{String(value)}</dd>
        </div>
      ))}
    </dl>
  )
}

export function AuditTrailPage() {
  const { user } = useAuth()
  const [documentIdInput, setDocumentIdInput] = useState('')
  const [actionInput, setActionInput] = useState('')
  const [filters, setFilters] = useState({})
  const [page, setPage] = useState(1)
  const [events, setEvents] = useState([])
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 0,
  })
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [verification, setVerification] = useState(null)
  const [verificationError, setVerificationError] = useState('')
  const [isVerifying, setIsVerifying] = useState(false)

  function refreshAuditEvents() {
    setIsLoading(true)
    setLoadError('')
    setRefreshVersion((version) => version + 1)
  }

  useEffect(() => {
    let active = true

    getAuditEvents({ page, limit: 25, ...filters })
      .then((result) => {
        if (active) {
          setEvents(result.events)
          setPagination(result.pagination)
          setLoadError('')
        }
      })
      .catch(() => {
        if (active) {
          setEvents([])
          setPagination({
            page,
            limit: 25,
            total: 0,
            totalPages: 0,
          })
          setLoadError('Audit records could not be loaded. Please try again.')
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [filters, page, refreshVersion])

  function handleFilterSubmit(event) {
    event.preventDefault()
    setIsLoading(true)
    setLoadError('')
    setPage(1)
    setFilters({
      documentId: documentIdInput.trim() || undefined,
      action: actionInput || undefined,
    })
  }

  async function handleVerification() {
    setVerificationError('')
    setIsVerifying(true)
    try {
      const result = await verifyAuditIntegrity()
      setVerification(result.verification)
    } catch (error) {
      setVerificationError(
        error.message ?? 'Audit integrity could not be verified.',
      )
    } finally {
      setIsVerifying(false)
    }
  }

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">SECURITY RECORDS</div>
          <h1>Audit Trail</h1>
          <p>Review security events for documents you own and your account activity.</p>
        </div>
      </div>

      <section className="content-card audit-card">
        <div className="audit-integrity-panel">
          <div>
            <span className="card-kicker">CHAIN INTEGRITY</span>
            <p>
              {verification
                ? (verification.valid
                  ? `Verified ${verification.checkedCount} records through sequence ${verification.latestSequence ?? '—'}.`
                  : `Integrity check failed: ${verification.reason} at sequence ${verification.invalidSequence ?? 'unknown'}.`)
                : 'The chain has not been verified in this session.'}
            </p>
          </div>
          {user.role === 'ADMIN' ? (
            <button
              className="document-action-button"
              disabled={isVerifying}
              onClick={handleVerification}
              type="button"
            >
              {isVerifying ? 'Verifying…' : 'Verify audit chain'}
            </button>
          ) : (
            <span className="audit-muted">Verification is administrator-only.</span>
          )}
        </div>
        {verificationError && (
          <p className="form-message error-message" role="alert">{verificationError}</p>
        )}

        <form className="audit-filters" onSubmit={handleFilterSubmit}>
          <div className="audit-filter-field">
            <label htmlFor="audit-document-id">Document ID</label>
            <input
              id="audit-document-id"
              onChange={(event) => setDocumentIdInput(event.target.value)}
              placeholder="Filter by document UUID"
              value={documentIdInput}
            />
          </div>
          <div className="audit-filter-field">
            <label htmlFor="audit-action">Action</label>
            <select
              id="audit-action"
              onChange={(event) => setActionInput(event.target.value)}
              value={actionInput}
            >
              <option value="">All actions</option>
              {auditActions.map((action) => (
                <option key={action} value={action}>{action.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </div>
          <button className="share-manager-button" type="submit">Apply filters</button>
        </form>

        {loadError && <p className="form-message error-message" role="alert">{loadError}</p>}
        {isLoading ? (
          <p className="documents-status" role="status">Loading audit records…</p>
        ) : loadError ? (
          <button
            className="document-action-button"
            onClick={refreshAuditEvents}
            type="button"
          >
            Try again
          </button>
        ) : events.length === 0 ? (
          <p className="documents-status">No authorized audit events match these filters.</p>
        ) : (
          <>
            <div className="document-table-scroll">
              <table className="document-table audit-table">
                <thead>
                  <tr>
                    <th scope="col">Actor</th>
                    <th scope="col">Action</th>
                    <th scope="col">Document</th>
                    <th scope="col">Timestamp</th>
                    <th scope="col">Details</th>
                    <th scope="col">Verification</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((event) => (
                    <tr key={event.eventId}>
                      <td>{event.actor}</td>
                      <td><span className="audit-action">{event.action}</span></td>
                      <td>
                        {event.documentName ?? '—'}
                        {event.documentId && (
                          <span className="audit-id">{event.documentId}</span>
                        )}
                      </td>
                      <td>{formatTimestamp(event.occurredAt)}</td>
                      <td><AuditDetails details={event.details} /></td>
                      <td>
                        <span className={getVerificationStatus(event, verification) === 'Verified'
                          ? 'audit-verified'
                          : 'audit-unverified'}
                        >
                          {getVerificationStatus(event, verification)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="audit-pagination">
              <span>
                {pagination.total} events · Page {pagination.page} of {Math.max(pagination.totalPages, 1)}
              </span>
              <div>
                <button
                  className="document-action-button"
                  disabled={isLoading || page <= 1}
                  onClick={() => {
                    setIsLoading(true)
                    setLoadError('')
                    setPage((currentPage) => currentPage - 1)
                  }}
                  type="button"
                >
                  Previous
                </button>
                <button
                  className="document-action-button"
                  disabled={isLoading || page >= pagination.totalPages}
                  onClick={() => {
                    setIsLoading(true)
                    setLoadError('')
                    setPage((currentPage) => currentPage + 1)
                  }}
                  type="button"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </>
  )
}
