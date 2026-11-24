import { useEffect } from 'react'
import { ViewerConfigProvider, useViewerConfig } from './context/ViewerConfig.jsx'
import { AuthProvider, useAuth } from './context/AuthContext.jsx'
import { DataSourceProvider } from './context/DataSource.jsx'
import { useSubstance, useStudySummary } from './hooks/useAmbit.js'
import SubstancePanel from './components/SubstancePanel.jsx'
import StudyViewer from './components/StudyViewer.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import './styles/viewer.css'

// Drives the AMBIT load sequence (StudyKit.querySubstance): substance → studysummary,
// with composition fetched by CompositionView. Inputs arrive as props (no URL parsing);
// the standalone App / an embedding host decides what to show.
function ViewerBody({ substanceUri, substanceId, initialTab, documentUuid, showHeader }) {
  const { apiBase } = useViewerConfig()
  const { load: loadSubstance, data: substance, loading, error } = useSubstance()
  const { load: loadSummary, data: summary } = useStudySummary()

  const target = substanceUri || (substanceId ? `substance/${substanceId}` : null)
  useEffect(() => {
    if (target) loadSubstance(target)
  }, [target, loadSubstance])

  const substanceURI = substance?.URI
  useEffect(() => {
    if (substanceURI) loadSummary(substanceURI + '/studysummary')
  }, [substanceURI, loadSummary])

  if (!target) {
    return <div className="jtox-empty">No substance specified — pass <code>substanceUri</code> or <code>substanceId</code> + <code>apiBase</code>.</div>
  }
  if (loading) return <div className="jtox-loading jtox-loading-block">Loading substance…</div>
  if (error) return <div className="jtox-error jtox-error-block">Error loading substance: {error}</div>
  if (!substance) return <div className="jtox-empty">Substance not found.</div>

  return (
    <div className="jtox-viewer">
      {showHeader && (
        <header className="jtox-header">
          <span className="jtox-header-title">{substance.publicname || substance.name || 'Substance'}</span>
          <span className="jtox-header-sub">{apiBase}</span>
        </header>
      )}
      <ErrorBoundary label="SubstancePanel">
        <SubstancePanel
          substance={substance}
          compositionUri={substanceURI ? substanceURI + '/composition' : null}
        />
      </ErrorBoundary>
      {summary?.length ? (
        <StudyViewer
          summary={summary}
          initialTab={initialTab}
          documentUuid={documentUuid}
          substance={substance}
        />
      ) : null}
    </div>
  )
}

// Public component. Auth: `token` (when provided) is owned by the host; `getToken` is
// the same for a host whose token rotates (see AuthContext); omitted ⇒ passive
// URL/sessionStorage/postMessage auth is used. Config props override package
// defaults. `source` injects a custom data source (defaults to the AMBIT REST adapter).
//
// Body props: `substanceUri` / `substanceId` say what to load; `initialTab` opens a
// topcategory; `documentUuid` (= one AMBIT study's uuid, the protocol application) opens
// the study itself — the tab holding it is resolved by StudyViewer, so a host that only
// knows the study id does not have to know its topcategory as well.
export default function SubstanceStudyViewer({
  token, getToken, apiBase, convertBase, showDiagrams, columnConfig, proxyFrom, proxyTo, source, ...body
}) {
  const configValue = { apiBase, convertBase, showDiagrams, columnConfig, proxyFrom, proxyTo }
  return (
    <ViewerConfigProvider value={configValue}>
      <AuthProvider token={token ?? undefined} getToken={getToken}>
        <DataSourceProvider source={source}>
          <div className="jtoxkit-root">
            <ViewerBody {...body} />
          </div>
        </DataSourceProvider>
      </AuthProvider>
    </ViewerConfigProvider>
  )
}

export { useAuth }
