import type { z } from 'zod';
import { Bar, BarChart, CartesianGrid, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { reportSchema } from '../shared/report-schema.mjs';

type Chart = Extract<z.infer<typeof reportSchema>['blocks'][number], { type: 'chart' }>;
const colors = Array.from({ length: 8 }, (_, index) => `var(--chart-${index + 1})`);
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export function ReportChart({ block }: { block: Chart }) {
  const data = block.points.map((point, index) => ({ ...point, fill: colors[index % colors.length] }));
  const format = (value: number) => block.format === 'usd' ? money.format(value)
    : block.format === 'percent' ? number.format(value) + '%' : number.format(value);
  const tick = (value: number) => block.format === 'usd'
    ? (value < 0 ? '-$' : '$') + compact.format(Math.abs(value)) : block.format === 'percent' ? value + '%' : compact.format(value);
  const tooltip = (value: unknown) => [format(Number(value)), 'Value'];
  return (
    <figure className="report-card report-chart">
      <figcaption><h2>{block.title}</h2>{block.description && <p>{block.description}</p>}</figcaption>
      <div className="report-chart-frame">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{width: 700, height: 265}}>
          {block.variant === 'donut' ? <PieChart>
            <Pie data={data} nameKey="label" dataKey="value" innerRadius="57%" outerRadius="88%" isAnimationActive={false} />
            <Tooltip formatter={tooltip} />
          </PieChart> : block.variant === 'line' ? <LineChart data={data}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={19} />
            <YAxis tickFormatter={tick} tick={{ fontSize: 11 }} width={64} />
            <Tooltip formatter={tooltip} />
            <Line type="linear" dataKey="value" stroke="var(--chart-1)" strokeWidth={2.5} isAnimationActive={false} />
          </LineChart> : <BarChart data={data}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={19} />
            <YAxis tickFormatter={tick} tick={{ fontSize: 11 }} width={64} />
            <Tooltip formatter={tooltip} />
            <Bar dataKey="value" fill="var(--chart-1)" maxBarSize={46} isAnimationActive={false} />
          </BarChart>}
        </ResponsiveContainer>
      </div>
      {block.variant === 'donut' && <ul className="report-chart-legend">
        {data.map((item, index) => <li key={index}><span style={{ backgroundColor: item.fill }} />{item.label}</li>)}
      </ul>}
      <details className="report-chart-values"><summary>View chart data</summary>
        <div className="report-table-scroll" tabIndex={0} role="region" aria-label={block.title + ' values'}>
          <table className="report-table">
            <thead><tr><th scope="col">Category</th><th scope="col">Value</th></tr></thead>
            <tbody>{data.map((item, index) => <tr key={index}><td>{item.label}</td><td>{format(item.value)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
