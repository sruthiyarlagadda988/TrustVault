import { useEffect, useState } from 'react'
import {
  createDocumentShare,
  getDocumentShares,
  revokeDocumentShare,
  updateDocumentSharePermission,
} from './api.js'

function messageFromError(error) {
  const details = error.details?.map(({ message }) => message).filter(Boolean)
  return details?.length ? details.join(' ') : error.message
}

function formatShareDate(value) {
  return new Date(value).toLocaleString()
}

export function ShareManager({ document, csrfToken, onClose }) {
  const [shares, setShares] = useState([])
  const [permissionDrafts, setPermissionDrafts] = useState({})
  const [recipientEmail, setRecipientEmail] = useState('')
  const [permission, setPermission] = useState('VIEW')
  const [isLoading, setIsLoading] = useState(true)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [activeShareAction, setActiveShareAction] = useState(null)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [success, setSuccess] = useState('')

  function refreshShares() {
    setLoadError('')
    setIsLoading(true)
    setRefreshVersion((version) => version + 1)
  }

  useEffect(() => {
    let active = true
    getDocumentShares(document.id)
      .then(({ shares: documentShares }) => {
        if (active) {
          setShares(documentShares)
          setLoadError('')
          setPermissionDrafts(Object.fromEntries(
            documentShares.map((share) => [share.id, share.permission]),
          ))
        }
      })
      .catch((requestError) => {
        if (active) {
          setLoadError(messageFromError(requestError))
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
  }, [document.id, refreshVersion])

  async function handleShare(event) {
    event.preventDefault()
    setError('')
    setSuccess('')
    setIsSubmitting(true)

    try {
      const { share } = await createDocumentShare(
        document.id,
        recipientEmail,
        permission,
        csrfToken,
      )
      setShares((current) => [share, ...current])
      setPermissionDrafts((current) => ({ ...current, [share.id]: share.permission }))
      setSuccess(`Shared with ${share.recipient.email} using ${share.permission} permission.`)
      setRecipientEmail('')
      if (loadError) {
        refreshShares()
      }
    } catch (requestError) {
      setError(messageFromError(requestError))
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handlePermissionUpdate(share) {
    const nextPermission = permissionDrafts[share.id]
    if (!nextPermission || nextPermission === share.permission) {
      return
    }

    setError('')
    setSuccess('')
    setActiveShareAction(share.id)
    try {
      const { share: updatedShare } = await updateDocumentSharePermission(
        share.id,
        nextPermission,
        csrfToken,
      )
      setShares((current) => current.map((item) => (
        item.id === updatedShare.id ? updatedShare : item
      )))
      setPermissionDrafts((current) => ({
        ...current,
        [updatedShare.id]: updatedShare.permission,
      }))
      setSuccess(`Permission updated for ${updatedShare.recipient.email}.`)
    } catch (requestError) {
      setError(messageFromError(requestError))
    } finally {
      setActiveShareAction(null)
    }
  }

  async function handleRevoke(share) {
    const confirmed = window.confirm(
      `Revoke access for ${share.recipient.email} to ${document.name}?`,
    )
    if (!confirmed) {
      return
    }

    setError('')
    setSuccess('')
    setActiveShareAction(share.id)
    try {
      const { share: revokedShare } = await revokeDocumentShare(share.id, csrfToken)
      setShares((current) => current.map((item) => (
        item.id === revokedShare.id ? revokedShare : item
      )))
      setSuccess(`Access revoked for ${revokedShare.recipient.email}.`)
    } catch (requestError) {
      setError(messageFromError(requestError))
    } finally {
      setActiveShareAction(null)
    }
  }

  return (
    <section className="share-manager" aria-labelledby="share-manager-title">
      <div className="share-manager-heading">
        <div>
          <span className="card-kicker">DOCUMENT ACCESS</span>
          <h2 id="share-manager-title">Share {document.name}</h2>
        </div>
        <button className="share-manager-close" onClick={onClose} type="button">
          Close
        </button>
      </div>

      <form className="share-form" onSubmit={handleShare}>
        <div className="share-form-field">
          <label htmlFor="share-recipient-email">Recipient email</label>
          <input
            id="share-recipient-email"
            autoComplete="email"
            maxLength={254}
            onChange={(event) => setRecipientEmail(event.target.value)}
            required
            type="email"
            value={recipientEmail}
          />
        </div>
        <div className="share-form-field">
          <label htmlFor="share-permission">Permission</label>
          <select
            id="share-permission"
            onChange={(event) => setPermission(event.target.value)}
            value={permission}
          >
            <option value="VIEW">VIEW — can view only</option>
            <option value="DOWNLOAD">DOWNLOAD — can view and download</option>
          </select>
        </div>
        <button className="share-manager-button share-submit" disabled={isSubmitting} type="submit">
          {isSubmitting ? 'Sharing…' : 'Share document'}
        </button>
      </form>

      {loadError && <p className="form-message error-message" role="alert">{loadError}</p>}
      {error && <p className="form-message error-message" role="alert">{error}</p>}
      {success && <p className="form-message success-message" role="status">{success}</p>}

      <div className="share-history">
        <h3>People with access</h3>
        {isLoading ? (
          <p className="documents-status" role="status">Loading sharing records…</p>
        ) : loadError ? (
          <button
            className="document-action-button"
            onClick={refreshShares}
            type="button"
          >
            Try again
          </button>
        ) : shares.length === 0 ? (
          <p className="documents-status">This document has not been shared.</p>
        ) : (
          <div className="document-table-scroll">
            <table className="document-table">
              <thead>
                <tr>
                  <th scope="col">Recipient</th>
                  <th scope="col">Permission</th>
                  <th scope="col">Shared</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shares.map((share) => {
                  const isRevoked = Boolean(share.revokedAt)
                  const isBusy = activeShareAction === share.id
                  const draft = permissionDrafts[share.id] ?? share.permission
                  return (
                    <tr key={share.id}>
                      <td>
                        <span className="recipient-name">{share.recipient.fullName}</span>
                        <span className="recipient-email">{share.recipient.email}</span>
                      </td>
                      <td>
                        {isRevoked ? (
                          share.permission
                        ) : (
                          <select
                            aria-label={`Permission for ${share.recipient.email}`}
                            disabled={Boolean(activeShareAction)}
                            onChange={(event) => setPermissionDrafts((current) => ({
                              ...current,
                              [share.id]: event.target.value,
                            }))}
                            value={draft}
                          >
                            <option value="VIEW">VIEW</option>
                            <option value="DOWNLOAD">DOWNLOAD</option>
                          </select>
                        )}
                      </td>
                      <td>{formatShareDate(share.createdAt)}</td>
                      <td>
                        <span className={isRevoked ? 'revoked-badge' : 'private-badge'}>
                          {isRevoked ? 'Revoked' : 'Active'}
                        </span>
                      </td>
                      <td>
                        {!isRevoked && (
                          <div className="document-actions">
                            {draft !== share.permission && (
                              <button
                                className="document-action-button"
                                disabled={Boolean(activeShareAction)}
                                onClick={() => handlePermissionUpdate(share)}
                                type="button"
                              >
                                {isBusy ? 'Saving…' : 'Save'}
                              </button>
                            )}
                            <button
                              className="document-action-button revoke-button"
                              disabled={Boolean(activeShareAction)}
                              onClick={() => handleRevoke(share)}
                              type="button"
                            >
                              {isBusy ? 'Revoking…' : 'Revoke access'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
