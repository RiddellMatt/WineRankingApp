import { Component, type ErrorInfo, type ReactNode } from 'react'
import { captureError } from '../lib/analytics'
import { endLaunchAfterCrash } from '../lib/nativeSplash'

interface State {
  failed: boolean
}

/**
 * Last line of defence for a render crash: report it, and offer a reload
 * instead of a blank screen. Saved wines are untouched.
 */
export class AppErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    captureError(error, { source: 'render', component_stack: (info.componentStack ?? '').slice(0, 2000) })
    endLaunchAfterCrash()
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="auth-screen app-crash" role="alert">
        <h1 className="app-crash-title">Something went wrong</h1>
        <p className="auth-tagline">Your wines are safe. Reload to pick up where you left off.</p>
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    )
  }
}
