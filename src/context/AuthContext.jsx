import { createContext, useContext, useEffect, useRef, useState } from 'react'

// Token is passed in — never acquired here.
// Priority: 1) getToken prop (host owns a session and can rotate it)
//           2) token prop  3) URL param ?token=  4) sessionStorage  5) postMessage
// If no token: the viewer still works for public AMBIT resources; protected resources
// degrade gracefully. AMBIT also accepts cookie credentials (withCredentials), handled
// in the data source.

const AuthContext = createContext(null)
const STORAGE_KEY = 'jtoxkit_token'

// How often a getToken prop is re-read. A host's session refreshes well before
// expiry, so this only has to be shorter than the token's lifetime.
export const TOKEN_POLL_MS = 60000

function readToken() {
  // 1. URL param (deep-link pattern for standalone viewers)
  const params = new URLSearchParams(window.location.search)
  const urlToken = params.get('token')
  if (urlToken) {
    sessionStorage.setItem(STORAGE_KEY, urlToken)
    params.delete('token')
    const newUrl = [window.location.pathname, params.toString()].filter(Boolean).join('?')
    window.history.replaceState(null, '', newUrl)
    return urlToken
  }
  // 2. Cached in sessionStorage from previous navigation
  return sessionStorage.getItem(STORAGE_KEY) || null
}

// A getter decides on every call, so it may answer "" or throw when the host has no
// valid session. Either way the viewer keeps working anonymously.
function readGetter(getToken) {
  if (typeof getToken !== 'function') return null
  try {
    return getToken() || null
  } catch (err) {
    console.error('jtoxkit-react: getToken threw, continuing without a token', err)
    return null
  }
}

// `token` prop: when provided (embedded as a component, the host owns auth) it is used
// directly and URL/sessionStorage/postMessage acquisition is skipped. When omitted
// (standalone app) the token is read from the URL/sessionStorage and kept in sync via
// postMessage.
//
// `getToken` prop: for a host that owns a long-lived session (a Keycloak-backed site),
// where a value read once goes stale the moment the token rotates and the page then
// sends a dead one until it is reloaded. The getter is called on mount and every
// TOKEN_POLL_MS; only a CHANGE is pushed into state, so the data source is not
// rebuilt — and open study tabs are not re-fetched — on a tick that changed nothing.
// Must be cheap, may throw (treated as "no token"), and wins over `token` if both are
// given. Reading it is the host's job; this component never acquires a token itself.
export function AuthProvider({ token: tokenProp, getToken, children }) {
  const hasGetter = typeof getToken === 'function'
  // The effect below must not restart because a host passes a new inline function on
  // each render, so the latest getter is kept in a ref and read through it.
  const latestGetter = useRef(getToken)
  useEffect(() => {
    latestGetter.current = getToken
  })

  const [token, setToken] = useState(() =>
    hasGetter
      ? readGetter(getToken)
      : tokenProp !== undefined
        ? tokenProp
        : readToken()
  )

  useEffect(() => {
    if (hasGetter) {
      const sync = () =>
        setToken((prev) => {
          const next = readGetter(latestGetter.current)
          return prev === next ? prev : next
        })
      sync()
      const id = setInterval(sync, TOKEN_POLL_MS)
      return () => clearInterval(id)
    }
    if (tokenProp !== undefined) {
      setToken(tokenProp)
      return
    }
    const handler = (event) => {
      if (event.data?.type === 'keycloak_token' && event.data?.token) {
        sessionStorage.setItem(STORAGE_KEY, event.data.token)
        setToken(event.data.token)
      }
    }
    window.addEventListener('message', handler)
    return () => window.removeEventListener('message', handler)
  }, [hasGetter, tokenProp])

  return (
    <AuthContext.Provider value={{ token, authenticated: !!token }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext) || { token: null, authenticated: false }
