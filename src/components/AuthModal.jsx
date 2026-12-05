import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { useAuth } from '../AuthContext.jsx'
import { SITE_URL, STAFF_PIN } from '../data.js'
import { unlockPin } from '../pinAccess.js'
import { canUsePin, endPinSession, prunePinSessions, startPinSession } from '../pinSession.js'

// The auth modal's PIN mode unlocks the shop scope (tickets + store).
const PIN_SCOPE = 'shop'

// QR sign-in, device A (logged out): shows a code containing a one-time
// token. A phone that is already signed in opens that link and broadcasts
// its session on channel qr-login:<token>; whoever holds the token (only
// the screen showing the QR) can receive it.
function QrLoginPanel({ t, onSuccess, onError }) {
  const { supabase } = useAuth()
  const [token] = useState(() =>
    (crypto.randomUUID && crypto.randomUUID()) || Math.random().toString(36).slice(2) + Date.now().toString(36),
  )
  const [dataUrl, setDataUrl] = useState(null)
  const handlers = useRef({ onSuccess, onError })
  handlers.current = { onSuccess, onError }

  useEffect(() => {
    QRCode.toDataURL(`${SITE_URL}/#/qr-login?t=${encodeURIComponent(token)}`, {
      width: 240,
      margin: 1,
      color: { dark: '#23201c', light: '#faf6ef' },
    })
      .then(setDataUrl)
      .catch(() => setDataUrl(null))
  }, [token])

  useEffect(() => {
    const channel = supabase
      .channel(`qr-login:${token}`)
      .on('broadcast', { event: 'session' }, async ({ payload }) => {
        if (!payload?.access_token || !payload?.refresh_token) return
        const { error } = await supabase.auth.setSession({
          access_token: payload.access_token,
          refresh_token: payload.refresh_token,
        })
        if (error) handlers.current.onError(error.message)
        else handlers.current.onSuccess()
      })
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [supabase, token])

  return (
    <div className="auth-qr">
      {dataUrl && <img src={dataUrl} alt={t.auth.qrTitle} width={208} height={208} />}
      <p className="auth-qr-hint">{t.auth.qrHint}</p>
      <p className="auth-qr-hint">{t.auth.qrWaiting}</p>
    </div>
  )
}

export default function AuthModal({ onClose, t, initialMode = 'login', onResetDone }) {
  const { supabase } = useAuth()
  const [mode, setMode] = useState(initialMode) // 'login' | 'signup' | 'pin' | 'forgot' | 'reset' | 'qr'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  const go = (next) => {
    setMode(next)
    setError('')
    setNotice('')
    setPassword('')
  }

  const submit = async (e) => {
    e.preventDefault()
    setError('')

    if (mode === 'pin') {
      if (pin !== STAFF_PIN) {
        setError(t.checkout.pinWrong)
        return
      }
      // Max 7 devices may hold the PIN at the same time.
      setBusy(true)
      const { ok, count, max } = await canUsePin()
      if (!ok) {
        setBusy(false)
        setError(t.checkout.pinBusy.replace('{count}', count).replace('{max}', max))
        return
      }
      await startPinSession()
      prunePinSessions()
      setBusy(false)
      unlockPin(PIN_SCOPE)
      onClose()
      return
    }

    setNotice('')
    setBusy(true)

    if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName } },
      })
      if (error) {
        setError(error.message)
      } else if (data.user) {
        await supabase.from('profiles').upsert({
          id: data.user.id,
          email,
          full_name: fullName,
        })
        if (data.session) {
          onClose()
        } else {
          setNotice(t.auth.checkEmail)
        }
      }
    } else if (mode === 'forgot') {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/`,
      })
      if (error) setError(error.message)
      else {
        setNotice(t.auth.resetSent)
        setMode('login')
      }
    } else if (mode === 'reset') {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) setError(error.message)
      else {
        onResetDone?.()
        onClose()
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setError(error.message)
      else onClose()
    }

    setBusy(false)
  }

  const titles = {
    login: t.auth.signIn,
    signup: t.auth.signUp,
    pin: t.auth.pinTitle,
    forgot: t.auth.forgotTitle,
    reset: t.auth.forgotTitle,
    qr: t.auth.qrTitle,
  }

  const submitLabels = {
    login: t.auth.loginBtn,
    signup: t.auth.createAccount,
    pin: t.checkout.pinSubmit,
    forgot: t.auth.sendReset,
    reset: t.auth.updatePassword,
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal auth-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close" aria-label={t.modal.close} onClick={onClose}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
        <div className="modal-body">
          <h2>{titles[mode]}</h2>

          {notice && <p className="auth-notice">{notice}</p>}
          {error && <p className="auth-error">{error}</p>}

          {mode === 'qr' ? (
            <QrLoginPanel t={t} onSuccess={onClose} onError={setError} />
          ) : (
            <form onSubmit={submit} className="pay-grid">
              {mode === 'pin' ? (
                <div className="field">
                  <label htmlFor="auth-pin">{t.auth.pinLabel}</label>
                  <input
                    id="auth-pin"
                    className="pin-input"
                    autoComplete="off"
                    maxLength={12}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, ''))}
                    required
                  />
                  <div className="t-sub">{t.auth.pinHint}</div>
                </div>
              ) : (
                <>
                  {mode === 'signup' && (
                    <div className="field">
                      <label htmlFor="auth-name">{t.auth.fullName}</label>
                      <input id="auth-name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
                    </div>
                  )}
                  {mode !== 'reset' && (
                    <div className="field">
                      <label htmlFor="auth-email">{t.auth.email}</label>
                      <input id="auth-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                    </div>
                  )}
                  {mode !== 'forgot' && (
                    <div className="field">
                      <label htmlFor="auth-pass">{mode === 'reset' ? t.auth.newPassword : t.auth.password}</label>
                      <input
                        id="auth-pass"
                        type="password"
                        autoComplete={mode === 'signup' || mode === 'reset' ? 'new-password' : 'current-password'}
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                      />
                      {mode === 'login' && (
                        <button type="button" className="auth-link" onClick={() => go('forgot')}>
                          {t.auth.forgot}
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}

              <button type="submit" className="btn btn-primary" disabled={busy}>
                {submitLabels[mode]}
              </button>
            </form>
          )}

          {mode === 'login' || mode === 'pin' ? (
            <>
              {mode === 'login' && (
                <button type="button" className="auth-switch" onClick={() => go('qr')}>
                  {t.auth.qrLogin}
                </button>
              )}
              <button
                type="button"
                className="auth-switch"
                onClick={() => go(mode === 'login' ? 'pin' : 'login')}
              >
                {mode === 'login' ? t.auth.usePinInstead : t.auth.haveAccount}
              </button>
            </>
          ) : (
            <button type="button" className="auth-switch" onClick={() => go('login')}>
              {t.auth.backToLogin}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
