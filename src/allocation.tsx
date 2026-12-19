import { Pie, PieChart, ResponsiveContainer } from 'recharts';
import { ChartPie } from 'lucide-react';
import { type Holding, formatPercent } from './holding-data';
import { formatMoney } from './portfolio';

const maximumSlices = 5;

export function Allocation({ holdings, total, placeholder }: {
  holdings: Holding[]; total: number; placeholder?: string;
}) {
  const ranked = holdings.filter(row => row.weight !== null)
    .sort((a, b) => b.marketValue! - a.marketValue! || a.id.localeCompare(b.id));
  const slices = ranked.slice(0, maximumSlices).map(row => ({
    id: row.id, name: row.symbol, value: row.marketValue!,
  }));
  const remaining = ranked.slice(maximumSlices);
  if (remaining.length) {
    slices.push({ id: 'other', name: `Other (${remaining.length})`, value: remaining.reduce((sum, row) => sum + row.marketValue!, 0) });
  }
  const chartData = slices.map((slice, index) => ({
    ...slice, fill: `var(--allocation-${index + 1})`,
  }));

  return (
    <section className="allocation-panel" aria-labelledby="allocation-title">
      <div className="allocation-heading">
        <h2 id="allocation-title">Holdings allocation</h2>
        <p>Share of priced long positions</p>
      </div>
      {placeholder || !chartData.length ? (
        <div className="allocation-empty"><ChartPie size={23} />{placeholder ?? 'No priced long positions in this view.'}</div>
      ) : (
        <div className="allocation-content">
          <div className="allocation-visual">
            <div className="donut" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 216, height: 216 }}>
                <PieChart accessibilityLayer={false}>
                  <Pie data={chartData} dataKey="value" nameKey="name" innerRadius="74%" outerRadius="97%"
                    startAngle={90} endAngle={-270} stroke="var(--surface)" strokeWidth={2} isAnimationActive={false} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="allocation-total">
              <span>Priced long value</span>
              <strong>{formatMoney(total)}</strong>
            </div>
          </div>
          <ul className="allocation-legend" aria-label="Allocation by holding">
            {chartData.map(slice => (
              <li key={slice.id}>
                <span className="slice-key" style={{ backgroundColor: slice.fill }} />
                <span className="slice-name">{slice.name}</span>
                <span title={formatMoney(slice.value)} className="slice-percent">{formatPercent(slice.value / total)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
