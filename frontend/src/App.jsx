import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AuthPage } from './auth/AuthPage.jsx'
import { AuthProvider } from './auth/AuthContext.jsx'
import { useAuth } from './auth/auth-context.js'
import { AuditTrailPage } from './audit/AuditTrailPage.jsx'
import { getAuditEvents } from './audit/api.js'
import {
  deleteDocument as deleteDocumentRecord,
  getMyDocuments,
  getSharedDocuments,
  uploadDocument,
} from './documents/api.js'
import { ShareManager } from './documents/ShareManager.jsx'
import { useDocumentActions } from './documents/useDocumentActions.js'
import './App.css'

const navigation = [
  { to: '/', label: 'Overview', icon: '◫', end: true },
  { to: '/documents', label: 'My documents', icon: '▤' },
  { to: '/shared', label: 'Shared with me', icon: '⇄' },
  { to: '/audit', label: 'Audit trail', icon: '◷' },
]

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

function RequireAuth({ children }) {
  const { user, sessionExpired } = useAuth()
  return user ? children : (
    <Navigate
      to="/login"
      replace
      state={sessionExpired ? { notice: 'Your session expired. Sign in again to continue.' } : undefined}
    />
  )
}

function GuestOnly({ children }) {
  const { user } = useAuth()
  return user ? <Navigate to="/" replace /> : children
}

function AppShell() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const pageTitle = navigation.find(({ to, end }) => (
    end ? location.pathname === to : location.pathname.startsWith(to)
  ))?.label ?? 'Workspace'

  async function handleLogout() {
    setIsLoggingOut(true)
    setLogoutError('')
    try {
      await logout()
      navigate('/login', { replace: true })
    } catch {
      setLogoutError('Sign out could not be completed. Please try again.')
    } finally {
      setIsLoggingOut(false)
    }
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" to="/" aria-label="TrustVault overview">
          <BrandMark />
          <span>Trust<span className="brand-accent">Vault</span></span>
        </Link>

        <div className="workspace-label">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Primary navigation">
          {navigation.map(({ to, label, icon, end }) => (
            <NavLink
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
              end={end}
              key={to}
              to={to}
            >
              <span className="nav-icon" aria-hidden="true">{icon}</span>
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="security-card">
            <span className="security-icon" aria-hidden="true">✓</span>
            <div>
              <strong>Privacy first</strong>
              <p>Private by design</p>
            </div>
          </div>
          <div className="sidebar-caption">Snovasys Fresher Hiring Challenge 2026</div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <span className="breadcrumb-separator">/</span>
            <strong>{pageTitle}</strong>
          </div>
          <div className="account-controls">
            <span className="account-name">{user.fullName}</span>
            <button
              className="logout-button"
              disabled={isLoggingOut}
              onClick={handleLogout}
              type="button"
            >
              {isLoggingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </header>
        {logoutError && <p className="logout-error" role="alert">{logoutError}</p>}
        <main className="page-content"><Outlet /></main>
      </div>
    </div>
  )
}

function PageHeading({ eyebrow, title, description }) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
    </div>
  )
}

function SetupNotice() {
  return (
    <div className="setup-notice" role="status">
      <span className="notice-icon" aria-hidden="true">i</span>
      <div>
        <strong>Private document access</strong>
        <p>Viewing, downloads, and sharing are checked by the server and recorded in the audit trail.</p>
      </div>
    </div>
  )
}

function EmptyState({ icon, title, description }) {
  return (
    <section className="empty-state">
      <div className="empty-icon" aria-hidden="true">{icon}</div>
      <h2>{title}</h2>
      <p>{description}</p>
    </section>
  )
}

function DashboardPage() {
  const { user } = useAuth()
  const [activity, setActivity] = useState([])
  const [isLoadingActivity, setIsLoadingActivity] = useState(true)
  const [activityError, setActivityError] = useState('')
  const [activityRefreshVersion, setActivityRefreshVersion] = useState(0)

  const refreshActivity = useCallback(() => {
    setIsLoadingActivity(true)
    setActivityError('')
    setActivityRefreshVersion((version) => version + 1)
  }, [])

  useEffect(() => {
    let active = true

    async function loadRecentActivity() {
      try {
        const firstPage = await getAuditEvents({ page: 1, limit: 5 })
        const latestPage = firstPage.pagination.totalPages > 1
          ? await getAuditEvents({
            page: firstPage.pagination.totalPages,
            limit: 5,
          })
          : firstPage

        if (active) {
          setActivity([...latestPage.events].reverse())
          setActivityError('')
        }
      } catch {
        if (active) {
          setActivity([])
          setActivityError('Recent activity could not be loaded. Please try again.')
        }
      } finally {
        if (active) {
          setIsLoadingActivity(false)
        }
      }
    }

    void loadRecentActivity()
    return () => {
      active = false
    }
  }, [activityRefreshVersion])

  return (
    <>
      <PageHeading
        eyebrow="YOUR PRIVATE WORKSPACE"
        title={`Welcome, ${user.fullName}.`}
        description="Your account is signed in. Upload and manage private documents from My Documents."
      />
      <SetupNotice />
      <div className="dashboard-grid">
        <section className="welcome-card">
          <div className="welcome-copy">
            <span className="welcome-tag">BUILT AROUND PRIVACY</span>
            <h2>Your private workspace is ready.</h2>
            <p>Your account is connected using a server-side session.</p>
          </div>
          <div className="welcome-art" aria-hidden="true">
            <div className="art-glow" />
            <div className="art-document"><span /><span /><span /></div>
            <div className="art-lock">⌑</div>
          </div>
        </section>
        <section className="principles-card">
          <div className="card-kicker">SECURITY PRINCIPLES</div>
          <ul className="principles-list">
            <li><span>01</span><div><strong>Private by default</strong><p>Files won't be publicly accessible.</p></div></li>
            <li><span>02</span><div><strong>Permission checked</strong><p>Access is enforced by the server.</p></div></li>
            <li><span>03</span><div><strong>Revocable sharing</strong><p>Access can be removed by its owner.</p></div></li>
          </ul>
        </section>
      </div>
      <section className="content-card activity-card">
        <div className="section-heading">
          <div><span className="card-kicker">WORKSPACE</span><h2>Recent activity</h2></div>
          <Link className="activity-link" to="/audit">View audit trail</Link>
        </div>
        {isLoadingActivity ? (
          <p className="documents-status" role="status">Loading recent activity…</p>
        ) : activityError ? (
          <div className="activity-load-error">
            <p className="form-message error-message" role="alert">{activityError}</p>
            <button className="document-action-button" onClick={refreshActivity} type="button">
              Try again
            </button>
          </div>
        ) : activity.length === 0 ? (
          <EmptyState
            icon="◷"
            title="No activity yet"
            description="Actions on your account and documents will appear here."
          />
        ) : (
          <ol className="activity-list">
            {activity.map((event) => (
              <li className="activity-item" key={event.eventId}>
                <span className="activity-bullet" aria-hidden="true">•</span>
                <div className="activity-copy">
                  <strong>{event.action.replace(/_/g, ' ')}</strong>
                  <span>{event.documentName ?? 'Account activity'}</span>
                </div>
                <time className="activity-time" dateTime={event.occurredAt}>
                  {formatUploadDate(event.occurredAt)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  )
}

function MyDocumentsPage() {
  const { csrfToken } = useAuth()
  const {
    activeDocumentAction,
    documentActionError,
    viewDocument,
    downloadDocument,
  } = useDocumentActions()
  const fileInput = useRef(null)
  const [documents, setDocuments] = useState([])
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [shareDocument, setShareDocument] = useState(null)
  const [selectedFile, setSelectedFile] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isUploading, setIsUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [uploadError, setUploadError] = useState('')
  const [uploadSuccess, setUploadSuccess] = useState('')
  const [deleteError, setDeleteError] = useState('')
  const [deleteSuccess, setDeleteSuccess] = useState('')
  const [deletingDocumentId, setDeletingDocumentId] = useState(null)

  const refreshDocuments = useCallback(() => {
    setIsLoading(true)
    setLoadError('')
    setRefreshVersion((version) => version + 1)
  }, [])

  useEffect(() => {
    let active = true

    getMyDocuments()
      .then(({ documents: ownedDocuments }) => {
        if (active) {
          setDocuments(ownedDocuments)
          setLoadError('')
        }
      })
      .catch(() => {
        if (active) {
          setLoadError('Your documents could not be loaded. Please try again.')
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
  }, [refreshVersion])

  async function handleUpload(event) {
    event.preventDefault()
    setUploadError('')
    setUploadSuccess('')

    if (!selectedFile) {
      setUploadError('Choose a document before uploading.')
      return
    }

    setIsUploading(true)
    setUploadProgress(0)
    try {
      const uploadedDocument = await uploadDocument(
        selectedFile,
        csrfToken,
        setUploadProgress,
      )
      setDocuments((currentDocuments) => [
        uploadedDocument,
        ...currentDocuments.filter((document) => document.id !== uploadedDocument.id),
      ])
      setUploadSuccess(`${uploadedDocument.name} was uploaded and is private to you.`)
      setSelectedFile(null)
      if (fileInput.current) {
        fileInput.current.value = ''
      }
    } catch (error) {
      setUploadError(error.message)
    } finally {
      setIsUploading(false)
    }
  }

  async function handleDelete(document) {
    if (!window.confirm(`Permanently remove ${document.name} from your workspace?`)) {
      return
    }

    setDeleteError('')
    setDeleteSuccess('')
    setDeletingDocumentId(document.id)
    try {
      const { message } = await deleteDocumentRecord(document.id, csrfToken)
      setDocuments((currentDocuments) => (
        currentDocuments.filter((item) => item.id !== document.id)
      ))
      setDeleteSuccess(message)
    } catch (error) {
      setDeleteError(error.message)
      try {
        const { documents: currentDocuments } = await getMyDocuments()
        setDocuments(currentDocuments)
      } catch {
        setLoadError('The document list could not be refreshed after the delete request.')
      }
    } finally {
      setDeletingDocumentId(null)
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="YOUR LIBRARY"
        title="My Documents"
        description="Upload and manage your private documents."
      />
      <section className="content-card library-card">
        <form className="upload-panel" onSubmit={handleUpload}>
          <div className="upload-panel-copy">
            <span className="card-kicker">PRIVATE STORAGE</span>
            <h2>Upload a document</h2>
            <p>PDF, DOC, DOCX, and TXT files up to 10 MB. Files stay private to your account.</p>
          </div>
          <label className="upload-file-label" htmlFor="document-file">Choose a document</label>
          <input
            ref={fileInput}
            id="document-file"
            className="upload-file-input"
            type="file"
            accept=".pdf,.doc,.docx,.txt"
            onChange={(event) => {
              setSelectedFile(event.target.files?.[0] ?? null)
              setUploadError('')
              setUploadSuccess('')
            }}
          />
          {selectedFile && (
            <p className="selected-file" aria-live="polite">
              Selected: {selectedFile.name} ({formatFileSize(selectedFile.size)})
            </p>
          )}
          {uploadError && <p className="form-message error-message" role="alert">{uploadError}</p>}
          {uploadSuccess && <p className="form-message success-message" role="status">{uploadSuccess}</p>}
          {isUploading && (
            <div className="upload-progress">
              <progress max="100" value={uploadProgress} aria-label="Upload progress" />
              <span>{uploadProgress}%</span>
            </div>
          )}
          <button className="primary-button upload-button" disabled={isUploading} type="submit">
            {isUploading ? 'Uploading…' : 'Upload privately'}
          </button>
        </form>

        <div className="documents-list">
          <div className="section-heading">
            <div><span className="card-kicker">YOUR FILES</span><h2>Uploaded documents</h2></div>
            {!isLoading && !loadError && (
              <span className="muted-label">
                {documents.length} {documents.length === 1 ? 'document' : 'documents'}
              </span>
            )}
          </div>
          {deleteError && <p className="form-message error-message" role="alert">{deleteError}</p>}
          {deleteSuccess && <p className="form-message success-message" role="status">{deleteSuccess}</p>}
          {loadError && (
            <div className="load-error-row">
              <p className="form-message error-message" role="alert">{loadError}</p>
              <button
                className="document-action-button"
                onClick={refreshDocuments}
                type="button"
              >
                Try again
              </button>
            </div>
          )}
          {documentActionError && (
            <p className="form-message error-message" role="alert">{documentActionError}</p>
          )}
          {isLoading ? (
            <p className="documents-status" role="status">Loading your documents…</p>
          ) : loadError && documents.length === 0 ? (
            null
          ) : documents.length === 0 ? (
            <EmptyState
              icon="▤"
              title="Your library is ready"
              description="Upload a document above. It will only be accessible to you."
            />
          ) : (
            <div className="document-table-scroll">
              <table className="document-table">
                <thead>
                  <tr>
                    <th scope="col">Document</th>
                    <th scope="col">File type</th>
                    <th scope="col">Size</th>
                    <th scope="col">Uploaded</th>
                    <th scope="col">Owner</th>
                    <th scope="col">Access</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map((document) => (
                    <tr key={document.id}>
                      <td className="document-name">{document.name}</td>
                      <td>{document.name.split('.').pop().toUpperCase()}</td>
                      <td>{formatFileSize(document.sizeBytes)}</td>
                      <td>{formatUploadDate(document.uploadedAt)}</td>
                      <td>{document.owner.fullName}</td>
                      <td><span className="private-badge">Owner access</span></td>
                      <td>
                        <div className="document-actions">
                          <button
                            className="document-action-button"
                            disabled={Boolean(activeDocumentAction) || deletingDocumentId === document.id}
                            onClick={() => viewDocument(document)}
                            type="button"
                          >
                            {activeDocumentAction?.id === document.id
                              && activeDocumentAction.action === 'view'
                              ? 'Opening…'
                              : 'View'}
                          </button>
                          <button
                            className="document-action-button"
                            disabled={Boolean(activeDocumentAction) || deletingDocumentId === document.id}
                            onClick={() => downloadDocument(document)}
                            type="button"
                          >
                            {activeDocumentAction?.id === document.id
                              && activeDocumentAction.action === 'download'
                              ? 'Downloading…'
                              : 'Download'}
                          </button>
                          <button
                            className="document-action-button"
                            disabled={deletingDocumentId === document.id}
                            onClick={() => setShareDocument(document)}
                            type="button"
                          >
                            Share
                          </button>
                          <button
                            className="document-action-button delete-button"
                            disabled={deletingDocumentId === document.id}
                            onClick={() => handleDelete(document)}
                            type="button"
                          >
                            {deletingDocumentId === document.id ? 'Deleting…' : 'Delete'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="documents-note">
                Documents have no public links. Each view or download request is checked by the server.
              </p>
            </div>
          )}
        </div>
        {shareDocument && (
          <ShareManager
            csrfToken={csrfToken}
            document={shareDocument}
            key={shareDocument.id}
            onClose={() => setShareDocument(null)}
          />
        )}
      </section>
    </>
  )
}

function formatFileSize(sizeBytes) {
  if (sizeBytes < 1024) return `${sizeBytes} B`
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatUploadDate(value) {
  return new Date(value).toLocaleString()
}

function SharedDocumentsPage() {
  const {
    activeDocumentAction,
    documentActionError,
    viewDocument,
    downloadDocument,
  } = useDocumentActions()
  const [documents, setDocuments] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)

  const refreshSharedDocuments = useCallback(() => {
    setIsLoading(true)
    setLoadError('')
    setRefreshVersion((currentVersion) => currentVersion + 1)
  }, [])

  useEffect(() => {
    let active = true

    getSharedDocuments()
      .then(({ documents: sharedDocuments }) => {
        if (active) {
          setDocuments(sharedDocuments)
        }
      })
      .catch(() => {
        if (active) {
          setLoadError('Shared documents could not be loaded. Please try again.')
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
  }, [refreshVersion])

  useEffect(() => {
    function refreshWhenVisible() {
      if (document.visibilityState === 'visible') {
        refreshSharedDocuments()
      }
    }

    window.addEventListener('focus', refreshWhenVisible)
    return () => window.removeEventListener('focus', refreshWhenVisible)
  }, [refreshSharedDocuments])

  return (
    <>
      <PageHeading
        eyebrow="SHARED ACCESS"
        title="Shared with me"
        description="Documents shared with your account appear here."
      />
      <section className="content-card library-card">
        <div className="shared-documents-toolbar">
          <button
            className="document-action-button"
            disabled={isLoading}
            onClick={refreshSharedDocuments}
            type="button"
          >
            {isLoading ? 'Refreshing…' : 'Refresh access'}
          </button>
        </div>
        {loadError && (
          <div className="load-error-row">
            <p className="form-message error-message" role="alert">{loadError}</p>
            <button
              className="document-action-button"
              onClick={refreshSharedDocuments}
              type="button"
            >
              Try again
            </button>
          </div>
        )}
        {documentActionError && (
          <p className="form-message error-message" role="alert">{documentActionError}</p>
        )}
        {isLoading ? (
          <p className="documents-status" role="status">Loading shared documents…</p>
        ) : loadError && documents.length === 0 ? (
          null
        ) : documents.length === 0 ? (
          <EmptyState
            icon="⇄"
            title="Nothing shared yet"
            description="Documents shared with you will appear here."
          />
        ) : (
          <div className="document-table-scroll">
            <table className="document-table">
              <thead>
                <tr>
                  <th scope="col">Document</th>
                  <th scope="col">Owner</th>
                  <th scope="col">Permission</th>
                  <th scope="col">Shared</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {documents.map((sharedDocument) => {
                  const isBusy = activeDocumentAction?.id === sharedDocument.documentId
                  return (
                    <tr key={sharedDocument.shareId}>
                      <td className="document-name">{sharedDocument.name}</td>
                      <td>{sharedDocument.owner.fullName}</td>
                      <td>
                        <span className="permission-badge">{sharedDocument.permission}</span>
                      </td>
                      <td>{formatUploadDate(sharedDocument.sharedAt)}</td>
                      <td>
                        <div className="document-actions">
                          <button
                            className="document-action-button"
                            disabled={Boolean(activeDocumentAction)}
                            onClick={() => viewDocument(sharedDocument)}
                            type="button"
                          >
                            {isBusy && activeDocumentAction.action === 'view' ? 'Opening…' : 'View'}
                          </button>
                          {sharedDocument.permission === 'DOWNLOAD' && (
                            <button
                              className="document-action-button"
                              disabled={Boolean(activeDocumentAction)}
                              onClick={() => downloadDocument(sharedDocument)}
                              type="button"
                            >
                              {isBusy && activeDocumentAction.action === 'download'
                                ? 'Downloading…'
                                : 'Download'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="documents-note">
              Permission is checked by the server every time you open a document.
            </p>
          </div>
        )}
      </section>
    </>
  )
}

function ApplicationRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={<GuestOnly><AuthPage mode="login" /></GuestOnly>}
      />
      <Route
        path="/register"
        element={<GuestOnly><AuthPage mode="register" /></GuestOnly>}
      />
      <Route element={<RequireAuth><AppShell /></RequireAuth>}>
        <Route index element={<DashboardPage />} />
        <Route path="documents" element={<MyDocumentsPage />} />
        <Route path="shared" element={<SharedDocumentsPage />} />
        <Route path="audit" element={<AuditTrailPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

function App() {
  return (
    <AuthProvider>
      <ApplicationRoutes />
    </AuthProvider>
  )
}

export default App
