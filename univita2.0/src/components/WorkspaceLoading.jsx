import React from 'react';
import './WorkspaceLoading.css';

export function LoadingPanel({ label = 'Loading records', standalone = false }) {
  return <section className={`uv-load-panel${standalone ? ' uv-load-standalone' : ''}`} role="status" aria-live="polite" aria-busy="true">
    <span className="uv-load-caption">{label}…</span>
    <div className="uv-load-metrics" aria-hidden="true">{[0,1,2].map(i => <div key={i}><span className="uv-load-bar uv-load-short"/><span className="uv-load-bar uv-load-value"/></div>)}</div>
    <div className="uv-load-grid" aria-hidden="true">{[0,1,2,3].map(i => <div className="uv-load-row" key={i}>{[0,1,2,3].map(j => <span key={j} className="uv-load-bar"/>)}</div>)}</div>
  </section>;
}
export function TableSkeleton({ columns = 4, rows = 4, label = 'Loading records' }) {
  return <><tr className="uv-load-table-caption"><td colSpan={columns}><span role="status" aria-live="polite">{label}…</span></td></tr>{Array.from({length:rows},(_,i) => <tr key={i} className="uv-load-table-row" aria-hidden="true">{Array.from({length:columns},(_,j) => <td key={j}><span className="uv-load-bar"/></td>)}</tr>)}</>;
}
export function LoadError({ message = 'Unable to load records.', onRetry }) {
  return <div className="uv-load-error" role="alert"><strong>{message}</strong><span>Check your connection and try again.</span>{onRetry && <button type="button" className="uv-load-retry" onClick={onRetry}>Retry</button>}</div>;
}
export class WorkspaceBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error('Workspace rendering failed:', error?.name); }
  componentDidUpdate(prev) { if (prev.route !== this.props.route && this.state.failed) this.setState({failed:false}); }
  render() {
    return this.state.failed ? <LoadError message="Unable to open this page." onRetry={() => window.location.reload()} /> : this.props.children;
  }
}
