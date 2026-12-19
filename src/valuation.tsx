import { useEffect, useId, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { z } from 'zod';
import { CalendarDays } from 'lucide-react';
import { AppSelector } from './app-selector';
import type { valuationSchema } from '../shared/report-schema.mjs';

type Block = z.infer<typeof valuationSchema>;
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const percentage = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });

function numeric(text: string, min: number, max: number) {
  if (!text.trim()) return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= min && value <= max ? value : null;
}

export function Valuation({ block, onDraftChange }: { block: Block; onDraftChange?: (value: Block | null) => void }) {
  const heading = useId();
  const [symbol, setSymbol] = useState(block.symbol);
  const [period, setPeriod] = useState(block.period);
  const [price, setPrice] = useState(block.referencePrice?.toString() ?? '');
  const [eps, setEps] = useState(block.eps.map(String));
  const [multiples, setMultiples] = useState(block.multiples.map(String));
  const [note, setNote] = useState(block.inputNote);
  const model = useMemo(() => {
    const referencePrice = numeric(price, .000001, 1_000_000);
    const earnings = eps.map(value => numeric(value, -100_000, 100_000));
    const exits = multiples.map(value => numeric(value, .000001, 1000));
    if ((price.trim() && referencePrice === null) || !earnings.every(value => value !== null) || !exits.every(value => value !== null)) return null;
    return { ...block, symbol: symbol.trim().toUpperCase(), period, referencePrice, eps: earnings, multiples: exits, inputNote: note.trim() };
  }, [block, symbol, period, price, eps, multiples, note]);
  useEffect(() => { onDraftChange?.(model); }, [model, onDraftChange]);

  return <section className="report-card projection-card valuation-card" aria-labelledby={heading}>
    <div className="projection-heading">
      <div><h2 id={heading}>{block.title}</h2><p>Implied share price from forward EPS and an assumed valuation multiple.</p></div>
      <Button label="Reset assumptions" onClick={() => {
        setSymbol(block.symbol); setPeriod(block.period); setPrice(block.referencePrice?.toString() ?? '');
        setEps(block.eps.map(String)); setMultiples(block.multiples.map(String)); setNote(block.inputNote);
      }} />
    </div>
    <div className="market-fields">
      <label>Ticker<input placeholder="Optional" value={symbol} maxLength={24} onChange={event => setSymbol(event.target.value)} /></label>
      <AppSelector label="EPS period" icon={<CalendarDays size={15} aria-hidden />} value={period}
        options={[{ value: 'NTM', label: 'Next twelve months' }, { value: 'Next fiscal year', label: 'Next fiscal year' }, { value: 'Custom', label: 'Custom period' }]}
        onChange={value => setPeriod(value as Block['period'])} />
      <label>Reference share price ($)<input type="number" min={0.000001} max={1_000_000} step="any"
        placeholder="Optional" value={price} onChange={event => setPrice(event.target.value)} /></label>
    </div>
    <fieldset className="projection-rates"><legend>Forward EPS ($)</legend><div className="projection-fields">
      {eps.map((value, i) => <label className="projection-input" key={i}><span>EPS {i + 1}</span><input type="number" step="any"
        value={value} onChange={event => setEps(eps.map((old, j) => i === j ? event.target.value : old))} /></label>)}
    </div></fieldset>
    <fieldset className="projection-rates"><legend>Exit P/E multiples</legend><div className="projection-fields">
      {multiples.map((value, i) => <label className="projection-input" key={i}><span>Multiple {i + 1}</span><input type="number" min={0.000001} step="any"
        value={value} onChange={event => setMultiples(multiples.map((old, j) => i === j ? event.target.value : old))} /></label>)}
    </div></fieldset>
    <label className="market-prompt">Input source, period details, or notes<textarea rows={2} maxLength={400} value={note} onChange={event => setNote(event.target.value)} /></label>
    {model ? <div className="report-table-scroll projection-results valuation-matrix" tabIndex={0} role="region" aria-label="Implied share prices">
      <table className="report-table">
        <thead><tr><th scope="col">{model.symbol ? model.symbol + ' EPS' : 'EPS'}</th>{model.multiples.map((multiple, i) => <th scope="col" key={i}>{multiple}× P/E</th>)}</tr></thead>
        <tbody>{model.eps.map((earnings, i) => <tr key={i}><th scope="row">{money.format(earnings)}</th>
          {model.multiples.map((multiple, j) => {
            const implied = earnings * multiple;
            return <td key={j}>{earnings > 0 ? <><strong>{money.format(implied)}</strong>{model.referencePrice !== null
              && <small>{percentage.format(implied / model.referencePrice - 1)} vs reference</small>}</> : '—'}</td>;
          })}
        </tr>)}</tbody>
      </table>
    </div> : <p role="status" className="projection-method">Enter valid earnings and positive multiples or reference prices.</p>}
    <p className="projection-method">Implied price = forward EPS × assumed P/E. Positive EPS supports this calculation. Inputs are manual scenario assumptions.</p>
  </section>;
}
