import { useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import Header from './components/Header.jsx'
import NavTabs from './components/NavTabs.jsx'
import TourNav from './components/TourNav.jsx'
import TourGrid from './components/TourGrid.jsx'
import TourModal from './components/TourModal.jsx'
import Checkout from './components/Checkout.jsx'
import SilverPage from './components/SilverPage.jsx'
import LoyaltyCard from './components/LoyaltyCard.jsx'
import ShopPage from './components/ShopPage.jsx'
import QrClaimListener from './components/QrClaimListener.jsx'
import { AdminEntry } from './components/AdminPanel.jsx'
import PinCounter from './components/PinCounter.jsx'
import AuthModal from './components/AuthModal.jsx'
import { CATEGORIES, SITE_URL } from './data.js'
import { getQrSessionId, usePinUnlocked } from './pinAccess.js'
import { AuthProvider, useAuth } from './AuthContext.jsx'
import { translations } from './i18n.js'
import mainLogo from './assets/main-logo.jpeg'

const SHOP_SCOPE = 'shop'

// Site-wide gate: until the visitor signs in OR unlocks the staff PIN,
// nothing but this screen renders. The PIN stays unlocked for the whole
// page session (until the tab is closed or refreshed) and each unlocked
// device counts toward the 7-device limit.
function GateScreen({ t }) {
  const [authOpen, setAuthOpen] = useState(true)
  return (
    <div className="gate-screen">
      <div className="gate-brand">
        <img className="logo-img" src={mainLogo} alt="" />
        <h1>Հավերժական Հայրենիք</h1>
        <p className="t-sub">{t.gate.subtitle}</p>
      </div>
      <div className="gate-actions">
        <button type="button" className="btn btn-primary" onClick={() => setAuthOpen(true)}>
          👤 {t.auth.signIn}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setAuthOpen(true)}>
          🔐 {t.auth.usePinInstead}
        </button>
      </div>
      {authOpen && <AuthModal t={t} onClose={() => setAuthOpen(false)} />}
    </div>
  )
}

// Phone side of QR sign-in: the already signed-in phone approves the request
// and broadcasts its session to the device showing the QR (AuthModal's QR
// mode listens on the same one-time channel).
function QrLoginApprove({ token, t, onCancel }) {
  const { supabase, user } = useAuth()
  const [status, setStatus] = useState('idle') // idle | sending | done
  const [error, setError] = useState('')
  const sent = useRef(false)

  const approve = async () => {
    setError('')
    const { data } = await supabase.auth.getSession()
    const session = data.session
    if (!session) {
      setError(t.auth.qrNeedAccount)
      return
    }
    setStatus('sending')
    const channel = supabase.channel(`qr-login:${token}`)
    channel.subscribe(async (state) => {
      if (state !== 'SUBSCRIBED' || sent.current) return
      sent.current = true
      const { error: sendError } = await channel.send({
        type: 'broadcast',
        event: 'session',
        payload: {
          access_token: session.access_token,
          refresh_token: session.refresh_token,
        },
      })
      if (sendError) {
        setStatus('idle')
        setError(sendError.message)
      } else {
        setStatus('done')
      }
      setTimeout(() => supabase.removeChannel(channel), 3000)
    })
  }

  return (
    <div className="gate-screen">
      <div className="gate-brand">
        <img className="logo-img" src={mainLogo} alt="" />
        <h1>{t.auth.qrApproveTitle}</h1>
        <p className="t-sub">{status === 'done' ? t.auth.qrApproveDone : t.auth.qrApproveText}</p>
      </div>
      {status !== 'done' && (
        <div className="gate-actions">
          <button type="button" className="btn btn-primary" onClick={approve} disabled={!user || status === 'sending'}>
            {t.auth.qrApproveBtn}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {t.auth.backToLogin}
          </button>
        </div>
      )}
      {error && <p className="auth-error">{error}</p>}
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <Site />
    </AuthProvider>
  )
}

function Site() {
  const { user, loading, recovery, clearRecovery } = useAuth()
  const pinUnlocked = usePinUnlocked(SHOP_SCOPE)
  const gated = !loading && !user && !pinUnlocked
  const [lang, setLang] = useState('hy')
  // Day categories only (3/5/7) — the “all” option was removed.
  const [category, setCategory] = useState('3')
  const [selectedTour, setSelectedTour] = useState(null)
  const [checkoutTour, setCheckoutTour] = useState(null)
  const [loyaltyOpen, setLoyaltyOpen] = useState(false)
  const [route, setRoute] = useState(() => window.location.hash)
  const [qrDataUrl, setQrDataUrl] = useState(null)

  useEffect(() => {
    const onHash = () => setRoute(window.location.hash)
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // The footer QR encodes the DEPLOYED rewards link (not localhost) plus
  // this device's session id — so a phone scan credits the coins to the
  // device that DISPLAYED the code, not to the phone itself.
  useEffect(() => {
    const url = `${SITE_URL}/?s=${encodeURIComponent(getQrSessionId())}#/silver`
    QRCode.toDataURL(url, { width: 240, margin: 1, color: { dark: '#23201c', light: '#faf6ef' } })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(null))
  }, [])

  const t = translations[lang]

  // QR sign-in landing: a phone that scanned the login QR opens
  // <site>/#/qr-login?t=<token> and approves the sign-in from there.
  const qrToken = useMemo(() => {
    const m = route.match(/^#\/qr-login(?:\?(.*))?$/)
    return m ? new URLSearchParams(m[1] || '').get('t') : null
  }, [route])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  const hero = useMemo(() => {
    const copy = {
      hy: {
        title: 'Բացահայտիր Հավերժական Հայրենիքը',
        sub: 'Արմատներով ամուր, Գագաթներով վեհ',
      },
      en: {
        title: 'Discover the Eternal Homeland',
        sub: 'Strong in our roots, majestic on our peaks.',
      },
      ru: {
        title: 'Открой вечную Родину',
        sub: 'Крепки корнями, величественны вершинами.',
      },
    }
    return copy[lang]
  }, [lang])

  if (qrToken) {
    return (
      <QrLoginApprove
        token={qrToken}
        t={t}
        onCancel={() => {
          window.location.hash = ''
          setRoute('')
        }}
      />
    )
  }

  // Arrived from a password-reset email — ask for the new password first.
  if (recovery) {
    return <AuthModal t={t} initialMode="reset" onClose={clearRecovery} onResetDone={clearRecovery} />
  }

  if (gated) {
    return <GateScreen t={t} />
  }

  if (route === '#/silver' || route.startsWith('#/silver?')) {
    return (
      <SilverPage onBack={() => { window.location.hash = ''; setRoute('') }} />
    )
  }

  if (route === '#/shop' || route.startsWith('#/shop?')) {
    return (
      <ShopPage onBack={() => { window.location.hash = ''; setRoute('') }} />
    )
  }

  // Day count derived from the selected navbar category.
  const days = CATEGORIES.find((c) => c.id === category)?.days ?? null

  return (
    <>
      <Header lang={lang} onLangChange={setLang} t={t} />
      <NavTabs t={t} />
      <TourNav active={category} onChange={setCategory} t={t} />
      <QrClaimListener />

      <section className="hero">
        <div className="hero-inner">
          <h1>{hero.title}</h1>
          <p>{hero.sub}</p>
        </div>
      </section>

      <div className="admin-entry-wrap">
        <AdminEntry t={t} />
        <PinCounter t={t} />
      </div>

      <main style={{ flex: 1 }}>
        <TourGrid days={days} onOpen={setSelectedTour} lang={lang} t={t} />
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <strong style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <img src={mainLogo} alt="" width="26" height="26" style={{ borderRadius: 6, objectFit: 'cover' }} />
            Հավերժական Հայրենիք
          </strong>
          <span>+374 77 044201</span>
          {qrDataUrl && (
            <a className="qr-link" href="#/silver" aria-label="Silver coins">
              <img src={qrDataUrl} alt="Silver coins QR" width="84" height="84" />
              <span>🪙</span>
            </a>
          )}
          <a className="footer-link" href="#/shop" aria-label="Shop">
            🛍
          </a>
          <button type="button" className="footer-link loyalty-footer-btn" onClick={() => setLoyaltyOpen(true)}>
            ⭐
          </button>
        </div>
      </footer>

      {selectedTour && (
        <TourModal
          tour={selectedTour}
          lang={lang}
          t={t}
          onClose={() => setSelectedTour(null)}
          onBuy={() => {
            setCheckoutTour(selectedTour)
            setSelectedTour(null)
          }}
        />
      )}

      {checkoutTour && (
        <Checkout
          tour={checkoutTour}
          categoryDays={days}
          t={t}
          onClose={() => setCheckoutTour(null)}
        />
      )}

      {loyaltyOpen && <LoyaltyCard t={t} onClose={() => setLoyaltyOpen(false)} />}
    </>
  )
}
