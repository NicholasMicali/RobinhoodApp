import { useEffect, useId, useState, type CSSProperties } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { z } from 'zod';
import type { reportSchema } from '../shared/report-schema.mjs';
import { projectBalances } from './projection-math';

export type ProjectionBlock = Extract<z.infer<typeof reportSchema>['blocks'][number], { type: 'projection' }>;
const colors = ['var(--chart-5)', 'var(--chart-7)', 'var(--chart-1)', 'var(--chart-2)'];
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

function parsed(raw: string, min: number, max: number, integer = false) {
  if (raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value)) ? value : null;
}

function elapsed(month: number | null, years: number) {
  if (month === null) return `Outside ${years}-year horizon`;
  if (month === 0) return 'At starting balance';
  const whole = Math.floor(month / 12);
  const rest = month % 12;
  return [whole ? `${whole} yr` : '', rest ? `${rest} mo` : ''].filter(Boolean).join(' ');
}

function Assumption({ label, value, change, min, max, step, invalid, color }: {
  label: string; value: string; change: (value: string) => void; min: number; max: number; step: number;
  invalid: boolean; color?: string;
}) {
  return <label className="projection-input" style={color ? {'--scenario-color': color} as CSSProperties : undefined}>
    <span>{label}</span>
    <input type="number" inputMode="decimal" min={min} max={max} step={step} value={value}
      aria-invalid={invalid || undefined} onChange={event => change(event.currentTarget.value)} />
  </label>;
}

export function Projection({ block, onDraftChange }: {
  block: ProjectionBlock; onDraftChange?: (block: ProjectionBlock | null) => void;
}) {
  const heading = useId();
  const [start, setStart] = useState(String(block.startingBalance));
  const [monthly, setMonthly] = useState(String(block.monthlyContribution));
  const [horizon, setHorizon] = useState(String(block.years));
  const [rates, setRates] = useState(block.rates.map(String));
  const [targets, setTargets] = useState(block.targets.map(target => String(target.amount)));
  const balance = parsed(start, 0, 100_000_000);
  const contribution = parsed(monthly, 0, 1_000_000);
  const years = parsed(horizon, 1, 30, true);
  const returns = rates.map(rate => parsed(rate, -90, 50));
  const amounts = targets.map(value => parsed(value, 0.01, 100_000_000));
  const result = amounts.every(amount => amount !== null) && balance !== null && contribution !== null && years !== null && returns.every(rate => rate !== null)
    ? projectBalances(balance, contribution, returns, years * 12, amounts) : null;

  useEffect(() => {
    if (!onDraftChange) return;
    const startingBalance = parsed(start, 0, 100_000_000);
    const monthlyContribution = parsed(monthly, 0, 1_000_000);
    const years = parsed(horizon, 1, 30, true);
    const returns = rates.map(rate => parsed(rate, -90, 50));
    const amounts = targets.map(target => parsed(target, 0.01, 100_000_000));
    if (startingBalance === null || monthlyContribution === null || years === null
      || !returns.every(rate => rate !== null) || !amounts.every(amount => amount !== null)) {
      onDraftChange(null);
      return;
    }
    onDraftChange({ ...block, startingBalance, monthlyContribution, years, rates: returns,
      targets: amounts.map((amount, i) => ({ label: amount === block.targets[i].amount ? block.targets[i].label : money.format(amount), amount })),
    });
  }, [block, start, monthly, horizon, rates, targets, onDraftChange]);

  function reset() {
    setStart(String(block.startingBalance));
    setMonthly(String(block.monthlyContribution));
    setHorizon(String(block.years));
    setRates(block.rates.map(String));
    setTargets(block.targets.map(target => String(target.amount)));
  }

  return <section className="report-card projection-card" aria-labelledby={heading}>
    <div className="projection-heading">
      <div><h2 id={heading}>{block.title}</h2><p>Change the inputs to compare milestone timing.</p></div>
      <Button label="Reset assumptions" onClick={reset} />
    </div>
    <div className="projection-fields">
      <Assumption label="Starting balance ($)" value={start} change={setStart} min={0} max={100_000_000} step={0.01} invalid={balance === null} />
      <Assumption label="Monthly contribution ($)" value={monthly} change={setMonthly} min={0} max={1_000_000} step={0.01} invalid={contribution === null} />
      <Assumption label="Horizon (years)" value={horizon} change={setHorizon} min={1} max={30} step={1} invalid={years === null} />
    </div>
    <fieldset className="projection-rates">
      <legend>Annual return assumptions</legend>
      <div className="projection-fields">
        {rates.map((rate, i) => <Assumption key={i} label={`Scenario ${i + 1} (%)`} value={rate} color={colors[i]}
          change={value => setRates(previous => previous.map((old, j) => j === i ? value : old))}
          min={-90} max={50} step={0.1} invalid={returns[i] === null} />)}
      </div>
    </fieldset>
    {onDraftChange && <fieldset className="projection-rates">
      <legend>Milestone targets</legend>
      <div className="projection-fields">
        {targets.map((target, i) => <Assumption key={i} label={`Target ${i + 1} ($)`} value={target}
          change={value => setTargets(previous => previous.map((old, j) => i === j ? value : old))}
          min={0.01} max={100_000_000} step={0.01} invalid={amounts[i] === null} />)}
      </div>
    </fieldset>}
    {result && years !== null ? <>
      <div className="report-table-scroll projection-results" tabIndex={0} role="region" aria-label="Milestone timing by return scenario">
        <table className="report-table">
          <thead><tr><th scope="col">Annual return</th>{amounts.map((amount, i) => <th key={i} scope="col">{amount === block.targets[i].amount ? block.targets[i].label : money.format(amount ?? 0)}</th>)}<th scope="col">Balance after {years} {years === 1 ? 'year' : 'years'}</th></tr></thead>
          <tbody>{returns.map((rate, i) => <tr key={i}>
            <th scope="row"><span className="projection-swatch" style={{background: colors[i]}} />{rate}%</th>
            {result.milestones[i].map((month, j) => <td key={j}>{elapsed(month, years)}</td>)}
            <td>{money.format(result.balances[i])}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="report-chart-frame">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 700, height: 265 }}>
          <LineChart data={result.points} margin={{ top: 12, right: 12, bottom: 4, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis type="number" dataKey="month" domain={[0, years * 12]} tickFormatter={month => month === 0 ? 'Start' : `${Math.round(month / 12 * 10) / 10}y`} tick={{ fontSize: 11 }} />
            <YAxis tickFormatter={value => '$' + compact.format(value)} width={60} tick={{ fontSize: 11 }} />
            <Tooltip formatter={value => money.format(Number(value))} labelFormatter={month => `Month ${month}`} />
            {amounts.map((amount, i) => amount !== null && <ReferenceLine key={i} y={amount} stroke="var(--line-strong)" strokeDasharray="4 4" />)}
            {returns.map((rate, i) => <Line key={i} dataKey={`rate${i}`} name={`${rate}% annual return`}
              stroke={colors[i]} strokeWidth={2} dot={false} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </> : <p role="status" className="projection-method">Enter a nonnegative balance and contribution, 1–30 whole years, and returns from −90% to 50%, and positive targets.</p>}
    <p className="projection-method">Illustrative constant returns, converted to monthly rates. Contributions arrive at month-end. Values exclude taxes, fees, withdrawals, and inflation. {onDraftChange ? 'Save the scenario to keep these inputs.' : 'Edits apply to this view and reset on reload.'}</p>
  </section>;
}
