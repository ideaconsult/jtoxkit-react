import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { AuthProvider, TOKEN_POLL_MS, useAuth } from '../context/AuthContext.jsx'

beforeEach(() => {
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

afterEach(cleanup)

function Probe() {
  const auth = useAuth()
  return <pre data-testid="auth">{JSON.stringify(auth)}</pre>
}

function readAuth() {
  return JSON.parse(screen.getByTestId('auth').textContent)
}

describe('AuthProvider', () => {
  it('uses a controlled token prop without reading URL token state', () => {
    window.history.replaceState(null, '', '/?token=url-token')

    render(
      <AuthProvider token="prop-token">
        <Probe />
      </AuthProvider>
    )

    expect(readAuth()).toEqual({ token: 'prop-token', authenticated: true })
    expect(sessionStorage.getItem('jtoxkit_token')).toBeNull()
    expect(window.location.search).toBe('?token=url-token')
  })

  it('updates when the controlled token prop changes', async () => {
    const { rerender } = render(
      <AuthProvider token="one">
        <Probe />
      </AuthProvider>
    )

    rerender(
      <AuthProvider token="two">
        <Probe />
      </AuthProvider>
    )

    await waitFor(() => expect(readAuth()).toEqual({ token: 'two', authenticated: true }))
  })

  it('reads, stores, and removes an uncontrolled URL token', () => {
    window.history.replaceState(null, '', '/?token=url-token&tab=TOX')

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    )

    expect(readAuth()).toEqual({ token: 'url-token', authenticated: true })
    expect(sessionStorage.getItem('jtoxkit_token')).toBe('url-token')
    expect(window.location.search).toBe('?tab=TOX')
  })

  it('accepts an uncontrolled postMessage token', async () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    )

    window.postMessage({ type: 'keycloak_token', token: 'posted-token' }, '*')

    await waitFor(() => {
      expect(readAuth()).toEqual({ token: 'posted-token', authenticated: true })
    })
    expect(sessionStorage.getItem('jtoxkit_token')).toBe('posted-token')
  })

  describe('getToken', () => {
    it('reads the host token on mount', () => {
      render(
        <AuthProvider getToken={() => 'got-token'}>
          <Probe />
        </AuthProvider>
      )

      expect(readAuth()).toEqual({ token: 'got-token', authenticated: true })
      // a host-owned session is not mirrored into this package's storage
      expect(sessionStorage.getItem('jtoxkit_token')).toBeNull()
    })

    it('picks up a token the host rotates while the page is open', async () => {
      vi.useFakeTimers()
      try {
        let current = 'first'
        render(
          <AuthProvider getToken={() => current}>
            <Probe />
          </AuthProvider>
        )
        expect(readAuth()).toEqual({ token: 'first', authenticated: true })

        // advanced inside act(), and asserted directly: waitFor polls on timers too,
        // which are faked here
        current = 'rotated'
        await act(async () => {
          await vi.advanceTimersByTimeAsync(TOKEN_POLL_MS)
        })

        expect(readAuth()).toEqual({ token: 'rotated', authenticated: true })
      } finally {
        vi.useRealTimers()
      }
    })

    it('polls the LATEST getter after a host re-render, without changing the token when nothing did', async () => {
      vi.useFakeTimers()
      try {
        // A host that passes a new inline function on each render must not restart the
        // interval and must not be read through a stale closure: the latest getter is
        // held in a ref. `first` is replaced by `second` on re-render; only `second`
        // may be called from here on.
        const first = vi.fn(() => 'stable')
        const second = vi.fn(() => 'stable')
        const { rerender } = render(
          <AuthProvider getToken={first}>
            <Probe />
          </AuthProvider>
        )
        expect(readAuth()).toEqual({ token: 'stable', authenticated: true })
        const firstCalls = first.mock.calls.length

        rerender(
          <AuthProvider getToken={second}>
            <Probe />
          </AuthProvider>
        )
        await act(async () => {
          await vi.advanceTimersByTimeAsync(TOKEN_POLL_MS)
        })

        expect(second).toHaveBeenCalled()
        expect(first.mock.calls.length).toBe(firstCalls)   // the replaced getter is dropped
        // unchanged value => the same token, so a host's memoised data source survives
        expect(readAuth()).toEqual({ token: 'stable', authenticated: true })
      } finally {
        vi.useRealTimers()
      }
    })

    it('stays anonymous when the getter has nothing to give, or throws', () => {
      const { rerender } = render(
        <AuthProvider getToken={() => ''}>
          <Probe />
        </AuthProvider>
      )
      expect(readAuth()).toEqual({ token: null, authenticated: false })

      const err = console.error
      console.error = () => {}
      try {
        rerender(
          <AuthProvider getToken={() => { throw new Error('session gone') }}>
            <Probe />
          </AuthProvider>
        )
        expect(readAuth()).toEqual({ token: null, authenticated: false })
      } finally {
        console.error = err
      }
    })

    it('wins over a plain token prop', () => {
      render(
        <AuthProvider token="stale-value" getToken={() => 'fresh'}>
          <Probe />
        </AuthProvider>
      )

      expect(readAuth()).toEqual({ token: 'fresh', authenticated: true })
    })
  })
})
