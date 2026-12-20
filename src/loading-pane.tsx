export function LoadingPane({ label, kind = 'table', rows = 5 }: { label: string; kind?: 'table' | 'chart' | 'page'; rows?: number }) {
  return <div className={`loading-pane loading-pane-${kind}`} role="status" aria-label={label}>
    <span className="loading-pane-label">{label}</span>
    <div className="loading-pane-shapes" aria-hidden="true">
      {kind === 'chart' ? <><i className="skeleton skeleton-ring" /><div className="skeleton-legend">
        {Array.from({ length: 3 }, (_, index) => <i className="skeleton" key={index} />)}
      </div></> : Array.from({ length: rows }, (_, index) => <div className="skeleton-row" key={index}>
        <i className="skeleton" /><i className="skeleton" /><i className="skeleton" />
      </div>)}
    </div>
  </div>;
}
