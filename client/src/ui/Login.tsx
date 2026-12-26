import { useState, type FormEvent } from 'react'
import {
  ArrowRight,
  PenLine,
  BookOpenCheck,
  SlidersHorizontal,
  Check,
  Eye,
  EyeOff,
  LoaderCircle,
} from 'lucide-react'
import BrandFlightLogo from '../BrandFlightLogo'
import { roles, type Role } from '../lib/api'
import Flight from './Flight'

const options = [
  ['CREATOR', PenLine, 'Write and audit campaigns'],
  ['REVIEWER', BookOpenCheck, 'Give feedback and approve work'],
  ['MANAGER', SlidersHorizontal, 'Manage brand rules and team reviews'],
] as const

type Props = {
  demo: boolean
  busy: boolean
  error: string
  login: (payload: { email: string; password: string } | { role: Role }) => void
  clear: () => void
}
export default function Login({ demo, busy, error, login, clear }: Props) {
  const [credentials, setCredentials] = useState(false)
  const [visible, setVisible] = useState(false)
  const [role, setRole] = useState<Role>('CREATOR')
  const useDemo = demo && !credentials
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    if (!busy)
      login(useDemo ? { role } : { email: String(data.get('email')), password: String(data.get('password')) })
  }
  return (
    <main className="access">
      <div className="poster">
        <BrandFlightLogo variant="auth" />
        <Flight />
        <div className="poster-text">
          <h2>Before it goes live.</h2>
          <p>Check every claim, review the artwork and keep a record of what your team approved.</p>
        </div>
      </div>
      <div className="access-panel">
        <form className="entry" onSubmit={submit}>
          <h1>{useDemo ? 'Choose your role' : 'Welcome back'}</h1>
          <p>
            {useDemo
              ? 'Explore the demo workspace without a password.'
              : 'Sign in to your BrandFlight workspace.'}
          </p>
          {demo && (
            <div className="segmented" role="group" aria-label="Sign-in method">
              {['Demo access', 'Sign in'].map((text, i) => (
                <button
                  type="button"
                  key={text}
                  disabled={busy}
                  aria-pressed={credentials === !!i}
                  onClick={() => {
                    setCredentials(!!i)
                    clear()
                  }}
                >
                  {text}
                </button>
              ))}
            </div>
          )}
          {useDemo ? (
            <fieldset className="role-options" disabled={busy}>
              <legend className="sr">Workspace role</legend>
              {options.map(([key, Icon, hint]) => (
                <label key={key} className="role">
                  <input
                    type="radio"
                    name="role"
                    checked={role === key}
                    onChange={() => {
                      setRole(key)
                      clear()
                    }}
                  />
                  <span className="tile">
                    <Icon size={21} />
                  </span>
                  <span>
                    <strong>{roles[key]}</strong>
                    <small>{hint}</small>
                  </span>
                  <span className="radio">{role === key && <Check size={14} strokeWidth={3} />}</span>
                </label>
              ))}
            </fieldset>
          ) : (
            <fieldset className="credentials" disabled={busy}>
              <label>
                Email address
                <input
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  placeholder="you@company.com"
                />
              </label>
              <label htmlFor="password">Password</label>
              <div className="password">
                <input
                  name="password"
                  id="password"
                  type={visible ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  className="bare"
                  aria-label={visible ? 'Hide password' : 'Show password'}
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </fieldset>
          )}
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
          <button className="primary enter" disabled={busy}>
            {busy ? (
              <>
                <LoaderCircle className="spin" />
                Signing in…
              </>
            ) : (
              <>
                {useDemo ? 'Continue as ' + roles[role] : 'Sign in'}
                <ArrowRight />
              </>
            )}
          </button>
        </form>
      </div>
    </main>
  )
}
