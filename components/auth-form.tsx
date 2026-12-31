'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Eye, EyeOff, LoaderCircle } from 'lucide-react'
import { authClient } from '@/lib/auth-client'

export function AuthForm({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const router = useRouter()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const isSignUp = mode === 'sign-up'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const result = isSignUp
        ? await authClient.signUp.email({ name: name.trim(), email: email.trim(), password })
        : await authClient.signIn.email({ email: email.trim(), password })
      if (result.error) {
        setError('Unable to authenticate with those details. Check the fields and try again.')
        return
      }
      router.replace('/')
      router.refresh()
    } catch {
      setError('Unable to reach the authentication service. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-page">
      <section aria-labelledby="auth-title" className="auth-panel">
        <a aria-label="BOLI AI home" className="brand auth-brand" href="/">
          <span aria-hidden="true" className="brand-mark">b</span>
          <span className="brand-wordmark">BOLI <span>AI</span></span>
        </a>
        <p className="eyebrow">{isSignUp ? 'Start a new conversation' : 'Your AI workspace'}</p>
        <h1 id="auth-title">{isSignUp ? 'Create your account' : 'Welcome back'}</h1>
        <p className="auth-description">
          {isSignUp ? 'Use BOLI to think clearly, write, and find answers in English or Nepali.' : 'Sign in to continue your conversations.'}
        </p>
        <form className="auth-form" onSubmit={submit}>
          {isSignUp && (
            <label>
              Name
              <input autoComplete="name" maxLength={100} onChange={(event) => setName(event.target.value)} required value={name} />
            </label>
          )}
          <label>
            Email
            <input autoComplete="email" onChange={(event) => setEmail(event.target.value)} required type="email" value={email} />
          </label>
          <label>
            Password
            <span className="password-field">
              <input
                autoComplete={isSignUp ? 'new-password' : 'current-password'}
                minLength={8}
                onChange={(event) => setPassword(event.target.value)}
                required
                type={showPassword ? 'text' : 'password'}
                value={password}
              />
              <button
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((visible) => !visible)}
                type="button"
              >
                {showPassword ? <EyeOff /> : <Eye />}
              </button>
            </span>
          </label>
          {error && <p aria-live="polite" className="auth-error">{error}</p>}
          <button className="auth-submit" disabled={busy} type="submit">
            {busy && <LoaderCircle className="spin-icon" />}
            {busy ? 'Please wait…' : isSignUp ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <p className="auth-switch">{isSignUp ? 'Already have an account?' : 'New to BOLI AI?'} <Link href={isSignUp ? '/sign-in' : '/sign-up'}>{isSignUp ? 'Sign in' : 'Create an account'}</Link></p>
      </section>
    </main>
  )
}
