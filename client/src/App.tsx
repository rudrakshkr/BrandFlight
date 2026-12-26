import { lazy, Suspense, useEffect, useState, useCallback, useRef } from 'react'
import { Navigate, useLocation, useNavigate, matchPath } from 'react-router-dom'
import {
  Archive,
  BookOpen,
  CheckCheck,
  ChevronDown,
  FolderClosed,
  LayoutDashboard,
  LogOut,
  Menu,
  Mountain,
  PanelsTopLeft,
  X,
} from 'lucide-react'
import BrandFlightLogo from './BrandFlightLogo'
import {
  BRAND_ID,
  SESSION_KEY,
  home,
  message,
  post,
  request,
  roles,
  RequestError,
  type Role,
  type Session,
  type User,
} from './lib/api'
import Login from './ui/Login'
import type { BrandProfileData } from './RulebookPanel'
import Studio from './studio/Studio'
import { useDialogFocus } from './ui/useDialogFocus'

const Rulebook = lazy(() => import('./RulebookPanel'))
const Saved = lazy(() => import('./SavedSubmissionsPanel'))
const Queue = lazy(() => import('./ReviewQueuePanel'))
const Approved = lazy(() => import('./ApprovedCampaignsPanel'))
const Manager = lazy(() => import('./ManagerDashboard'))

const approved = { label: 'Approved', url: '/approved-campaigns', icon: Archive }
const queue = { label: 'Review queue', url: '/review', icon: CheckCheck }
const menus = {
  CREATOR: [
    { label: 'Campaign studio', url: '/audit/text', icon: PanelsTopLeft },
    { label: 'My campaigns', url: '/submissions', icon: FolderClosed },
    approved,
  ],
  MANAGER: [
    { label: 'Overview', url: '/manager', icon: LayoutDashboard },
    queue,
    { label: 'Brand rulebook', url: '/rulebook', icon: BookOpen },
    approved,
  ],
  REVIEWER: [queue, approved],
}
function Loading() {
  return (
    <div role="status" className="loading">
      <span className="bf-loading-spinner" />
      Opening workspace…
    </div>
  )
}

export default function App() {
  const navigate = useNavigate()
  const [session, setSession] = useState<Session | null>(null)
  const [restoring, setRestoring] = useState(!!sessionStorage.getItem(SESSION_KEY))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [demo, setDemo] = useState(import.meta.env.VITE_DEMO_MODE === 'true')
  const [online, setOnline] = useState<boolean | null>(null)
  const logout = useCallback(() => {
    sessionStorage.removeItem(SESSION_KEY)
    setSession(null)
    setError('')
    navigate('/login', { replace: true })
  }, [navigate])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const ping = () =>
      request<{ demo?: boolean }>('/api/health', { signal })
        .then((info) => {
          if (signal.aborted) return
          setOnline(true)
          setDemo(
            Boolean(info.demo ?? true) && (import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === 'true'),
          )
        })
        .catch(() => {
          if (!signal.aborted) setOnline(false)
        })
    void ping()
    window.addEventListener('online', ping)
    const interval = setInterval(ping, 60000)
    const token = sessionStorage.getItem(SESSION_KEY)
    if (token)
      request<{ user: User }>('/api/auth/me', { signal }, token)
        .then(({ user }) => {
          if (!signal.aborted) setSession({ token, user })
        })
        .catch((err) => {
          if (signal.aborted) return
          if (err instanceof RequestError && err.status === 401) sessionStorage.removeItem(SESSION_KEY)
          setError(message(err))
        })
        .finally(() => {
          if (!signal.aborted) setRestoring(false)
        })
    return () => {
      controller.abort()
      clearInterval(interval)
      window.removeEventListener('online', ping)
    }
  }, [])
  useEffect(() => {
    function expired() {
      logout()
      setError('Your session expired. Sign in again.')
    }
    window.addEventListener('bf:expired', expired)
    return () => window.removeEventListener('bf:expired', expired)
  }, [logout])
  async function login(data: { email: string; password: string } | { role: Role }) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await post<Session>('/api/auth/' + ('role' in data ? 'demo-login' : 'login'), data)
      if (!result.token || !result.user || !home[result.user.role])
        throw new Error('Unable to verify your account.')
      sessionStorage.setItem(SESSION_KEY, result.token)
      setSession(result)
      navigate(home[result.user.role], { replace: true })
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  if (restoring) return <Loading />
  if (!session)
    return <Login demo={demo} error={error} busy={busy} login={login} clear={() => setError('')} />
  return (
    <Workspace
      key={session.user.id}
      session={session}
      busy={busy}
      error={error}
      demo={demo}
      online={online}
      logout={logout}
      changeRole={(role) => login({ role })}
    />
  )
}

type WorkspaceProps = {
  session: Session
  busy: boolean
  error: string
  demo: boolean
  online: boolean | null
  logout: () => void
  changeRole: (role: Role) => void
}
function Workspace({ session, busy, error, demo, online, logout, changeRole }: WorkspaceProps) {
  const { user, token } = session
  const navigate = useNavigate()
  const { pathname, search, state } = useLocation()
  const [brand, setBrand] = useState<BrandProfileData | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const clearTarget = useCallback(() => setTarget(null), [])
  const [alert, setAlert] = useState('')
  const [open, setOpen] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const dirty = useRef(false)
  const markDirty = useCallback((value: boolean) => {
    dirty.current = value
  }, [])
  const links = menus[user.role]
  const draft = matchPath('/submissions/:id/edit', pathname)?.params.id
  const inStudio =
    user.role === 'CREATOR' && (!!draft || pathname === '/audit/text' || pathname === '/audit/image')
  const current = links.find((link) => link.url === (inStudio ? '/audit/text' : pathname))
  const props = { token }
  useDialogFocus()
  useEffect(() => {
    const c = new AbortController()
    request<BrandProfileData>('/api/brands/' + encodeURIComponent(BRAND_ID), { signal: c.signal }, token)
      .then((data) => {
        if (!c.signal.aborted) setBrand(data)
      })
      .catch((err) => {
        if (!c.signal.aborted) setAlert(message(err))
      })
    return () => c.abort()
  }, [token])
  useEffect(() => {
    window.scrollTo(0, 0)
    document.title = (current?.label ?? 'Workspace') + ' · BrandFlight'
  }, [current, draft])
  useEffect(() => {
    if (!alert) return
    const id = setTimeout(() => setAlert(''), 5300)
    return () => clearTimeout(id)
  }, [alert])
  useEffect(() => {
    const el = drawer.current
    if (open) el?.showModal()
    return () => el?.close()
  }, [open])
  if (!current) return <Navigate to={home[user.role]} replace />
  function confirmLeave() {
    if (dirty.current && !confirm('Discard the unsaved changes to this campaign?')) return false
    dirty.current = false
    return true
  }
  const nav = (
    <>
      <BrandFlightLogo />
      <div className="org">
        <span>
          <Mountain />
        </span>
        <div>
          <small>Workspace</small>
          <strong>{brand?.name ?? 'BrandFlight'}</strong>
        </div>
      </div>
      <nav aria-label="Workspace">
        {links.map(({ icon: Icon, label, url }) => (
          <button
            key={url}
            aria-current={current.url === url ? 'page' : undefined}
            onClick={() => {
              setOpen(false)
              if (url !== current.url) navigate(url)
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
      </nav>
      <div className="side-end">
        {demo && (
          <label className="switch-role">
            Demo role
            <div>
              <select
                aria-label="Switch demo role"
                disabled={busy}
                value={user.role}
                onChange={(e) => {
                  if (confirmLeave()) {
                    setOpen(false)
                    changeRole(e.target.value as Role)
                  }
                }}
              >
                {Object.entries(roles).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </div>
          </label>
        )}
        <div className="profile">
          <span className="avatar">
            {user.name
              .split(' ')
              .map((n) => n[0])
              .slice(0, 2)
              .join('')}
          </span>
          <div>
            <strong>{user.name}</strong>
            <small>{roles[user.role]}</small>
          </div>
          <button
            className="bare"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => {
              if (confirmLeave()) logout()
            }}
          >
            <LogOut />
          </button>
        </div>
      </div>
    </>
  )
  return (
    <div className="shell">
      <aside className="rail">{nav}</aside>
      <dialog
        className="drawer"
        aria-label="Navigation"
        ref={drawer}
        onCancel={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setOpen(false)
        }}
      >
        <aside>
          <button className="bare close-nav" aria-label="Close navigation" onClick={() => setOpen(false)}>
            <X />
          </button>
          {open && nav}
        </aside>
      </dialog>
      <div className="desk">
        <div className="topbar">
          <button className="bare opener" aria-label="Open navigation" onClick={() => setOpen(true)}>
            <Menu />
          </button>
          <span className="crumb">
            {brand?.name ?? 'Workspace'} <span>/</span>{' '}
          </span>
          <strong>{current.label}</strong>
          <span className="connection" data-online={online}>
            <i />
            {online === null ? 'Connecting' : online ? 'Connected' : 'Offline'}
          </span>
        </div>
        {busy && (
          <div className="loading switching" role="status">
            <span className="bf-loading-spinner" />
            Switching workspace…
          </div>
        )}
        <main className="page" key={current.url}>
          {error && (
            <p role="alert" className="alert">
              {error}
            </p>
          )}
          <Suspense fallback={<Loading />}>
            {inStudio ? (
              <Studio
                key={draft || 'new'}
                id={draft}
                markDirty={markDirty}
                token={token}
                brand={brand}
                startBlank={state?.blank === true}
                image={pathname === '/audit/image' || (!!draft && search.includes('view=image'))}
                notify={setAlert}
              />
            ) : pathname === '/submissions' ? (
              <Saved
                {...props}
                onNewDraft={() => navigate('/audit/text', { state: { blank: true } })}
                onOpenDraft={(id) => navigate('/submissions/' + encodeURIComponent(id) + '/edit')}
              />
            ) : pathname === '/manager' ? (
              <Manager
                {...props}
                onOpenReviewQueue={() => navigate('/review')}
                onOpenRulebook={() => navigate('/rulebook')}
                onOpenSubmission={(id) => {
                  setTarget(id)
                  navigate('/review')
                }}
              />
            ) : pathname === '/review' ? (
              <Queue {...props} initialSubmissionId={target} onInitialSelectionHandled={clearTarget} />
            ) : pathname === '/rulebook' ? (
              <Rulebook token={token} brandProfileId={BRAND_ID} onBrandLoaded={setBrand} />
            ) : (
              <Approved {...props} />
            )}
          </Suspense>
        </main>
      </div>
      {alert && (
        <div className="toast" role="status">
          {alert}
          <button className="bare" aria-label="Dismiss" onClick={() => setAlert('')}>
            <X />
          </button>
        </div>
      )}
    </div>
  )
}
