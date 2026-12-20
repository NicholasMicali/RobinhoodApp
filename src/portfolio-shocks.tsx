import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { calculateShock, type ShockAccount, type ShockTarget } from '../shared/shock-math.mjs';
import { AppSelector } from './app-selector';
import { formatMoney } from './portfolio';
import { ReportChart } from './report-chart';
import { Notice } from './workspace';

type Capture = { id: string; checkedAt: string; accounts: ShockAccount[]; targets: ShockTarget[] };

export default function PortfolioShocks() {
  const [capture, setCapture] = useState<Capture>();
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [kind, setKind] = useState('sector');
  const [targetId, setTargetId] = useState('');
  const [percent, setPercent] = useState('-15');
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [report, setReport] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    fetch('/api/portfolio-lab/shocks', {
      signal: controller.signal,
      ...(revision ? { method: 'POST', headers: { 'X-Investing-Analysis': '1' } } : {}),
    }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      if (!controller.signal.aborted) setCapture(data);
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message || 'Holdings could not be loaded.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [revision]);

  const options = capture?.targets.filter(target => target.id.startsWith('sector:') === (kind === 'sector')) ?? [];
  const target = options.find(target => target.id === targetId);
  const move = Number(percent);
  const valid = percent.trim() !== '' && Number.isFinite(move) && move >= -100 && move <= 1000;
  const result = capture && target && valid ? calculateShock(capture.accounts, target, move) : null;
  const points = result?.rows.flatMap(row => row.impact === null ? [] : [{ label: row.name, value: row.impact }]) ?? [];
  const defaultTitle = target ? `${target.label} ${move >= 0 ? '+' : ''}${move}% scenario` : 'Portfolio shock scenario';

  async function save() {
    if (!capture || !target || !valid || saving) return;
    setSaving(true);
    setError('');
    setReport('');
    try {
      const response = await fetch('/api/portfolio-lab/shocks/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Investing-Analysis': '1' },
        body: JSON.stringify({ captureId: capture.id, targetId: target.id, percent: move, title: title.trim() || defaultTitle }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      setReport(data.url);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the scenario.');
    } finally { setSaving(false); }
  }

  return <section className="report-card lab-panel" id="shock-scenarios" aria-labelledby="shock-heading">
    <div className="lab-heading"><div><h2 id="shock-heading">Shock scenarios</h2>
      <p>Apply a price move to a holding or sector and compare the dollar impact across all accounts.</p></div>
      <Button label="Refresh scenario prices" icon={<RefreshCw size={15} aria-hidden />} isLoading={loading}
        isDisabled={loading || saving} onClick={() => setRevision(value => value + 1)} />
    </div>
    {error && <Notice>{error}</Notice>}
    {!capture && loading && <p role="status">Loading scenario positions…</p>}
    {capture && <>
      <div className="replay-controls">
        <AppSelector label="Apply to" width={145} value={kind} options={[
          { value: 'sector', label: 'Sector' }, { value: 'holding', label: 'Holding' },
        ]} onChange={value => { setKind(value); setTargetId(''); }} />
        <AppSelector label={kind === 'sector' ? 'Scenario sector' : 'Scenario holding'} width={195} value={targetId}
          placeholder="Choose exposure" options={options.map(option => ({ label: option.label, value: option.id }))} onChange={setTargetId} />
        <label className="market-prompt shock-input">Price move (%)<input type="number" value={percent} min={-100} max={1000}
          step="any" onChange={event => setPercent(event.target.value)} /></label>
      </div>
      {!valid && <p role="status">Enter a price move from −100% to +1,000%.</p>}
      {target && result && <>
        <div className="shock-summary">
          <span>{result.partial ? 'Estimated change on available exposure' : 'Estimated combined change'}</span>
          <strong>{formatMoney(result.total)}</strong>
        </div>
        {points.length > 0 && <ReportChart block={{ type: 'chart', title: 'Estimated impact by account', variant: 'bar', format: 'usd', points }} />}
        <div className="table-scroll" role="region" aria-label="Account shock estimates" tabIndex={0}>
          <table className="lab-table">
            <thead><tr><th scope="col">Account</th><th scope="col">Priced exposure</th><th scope="col">Estimated impact</th><th scope="col">Coverage</th></tr></thead>
            <tbody>{result.rows.map(row => <tr key={row.name}>
              <th scope="row">{row.name}</th><td>{formatMoney(row.exposure)}</td><td>{formatMoney(row.impact)}</td>
              <td>{row.impact === null ? 'Unavailable' : [row.stale && 'Previous reading', row.missing > 0 && `${row.missing} unpriced`].filter(Boolean).join(' · ') || 'Priced'}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="replay-controls shock-save">
          <label className="market-prompt">Report title<input value={title} maxLength={160} placeholder={defaultTitle} onChange={event => setTitle(event.target.value)} /></label>
          <Button label="Save to Reports" variant="primary" isLoading={saving} isDisabled={loading || saving || result.total === null} onClick={() => void save()} />
          {report && <a href={report}>Open saved report <ArrowUpRight size={14} aria-hidden /></a>}
        </div>
      </>}
      <p className="asset-source">One-time move at fixed quantities. Sector labels are ticker-level. Cash and positions outside the selected exposure stay fixed.
        Holdings snapshot checked {new Date(capture.checkedAt).toLocaleString()}.</p>
    </>}
  </section>;
}
