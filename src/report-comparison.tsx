import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { z } from 'zod';
import type { reportSchema } from '../shared/report-schema.mjs';

type Chart = Extract<z.infer<typeof reportSchema>['blocks'][number], { type: 'comparison-chart' }>;
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format;
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format;
const compact = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, notation: 'compact' }).format;

export function ReportComparison({ block }: { block: Chart }) {
  const Chart = block.variant === 'line' ? LineChart : BarChart;
  const data = block.rows.map(row => ({ label: row.label, ...Object.fromEntries(row.values.map((value, index) => ['s' + index, value])) }));
  const color = (index: number) => `var(--chart-${index + 1})`;
  const display = (value: number) => block.format === 'usd' ? usd(value) : number(value) + (block.format === 'percent' ? '%' : '');
  return <figure className="report-card report-chart">
    <figcaption><h2>{block.title}</h2>{block.description && <p>{block.description}</p>}</figcaption>
    <ul className="report-chart-legend" aria-label="Series">{block.series.map((name, index) =>
      <li key={name}><span aria-hidden="true" style={{ backgroundColor: color(index) }} />{name}</li>)}</ul>
    <div className="report-chart-frame">
      <ResponsiveContainer width="100%" height="100%">
        <Chart data={data} margin={{ top: 10, right: 14, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={18} />
          <YAxis width={62} tick={{ fontSize: 11 }} domain={block.variant === 'line' ? ['auto', 'auto'] : undefined}
            tickFormatter={value => block.format === 'usd' ? (value < 0 ? '−$' : '$') + compact(Math.abs(value)) : compact(value) + (block.format === 'percent' ? '%' : '')} />
          <ReferenceLine y={0} stroke="var(--line)" />
          <Tooltip formatter={value => typeof value === 'number' ? display(value) : '—'} />
          {block.series.map((name, index) => block.variant === 'line'
            ? <Line key={name} name={name} dataKey={'s' + index} stroke={color(index)} strokeWidth={2} dot={false} isAnimationActive={false} />
            : <Bar key={name} name={name} dataKey={'s' + index} fill={color(index)} maxBarSize={36} isAnimationActive={false} />)}
        </Chart>
      </ResponsiveContainer>
    </div>
    <details className="report-chart-values"><summary>View chart data</summary>
      <div className="report-table-scroll" tabIndex={0} role="region" aria-label={block.title + ' values'}>
        <table className="report-table"><thead><tr><th scope="col">Category</th>{block.series.map(name => <th scope="col" key={name}>{name}</th>)}</tr></thead>
          <tbody>{block.rows.map((row, index) => <tr key={index}><th scope="row">{row.label}</th>
            {row.values.map((value, column) => <td key={column}>{value === null ? '—' : display(value)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  </figure>;
}
