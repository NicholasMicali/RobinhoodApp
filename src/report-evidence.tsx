import { useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { z } from 'zod';
import type { reportSchema } from '../shared/report-schema.mjs';

type Block = z.infer<typeof reportSchema>['blocks'][number];
type Sort = { column: number; descending: boolean };

export function ReportFindings({ block }: { block: Extract<Block, { type: 'findings' }> }) {
  return <section className="report-card">
    <h2>{block.title}</h2>
    <ul className="report-findings">{block.items.map((item, index) => <li key={index} data-tone={item.tone}>
      <div><h3>{item.title}</h3>{item.value && <strong>{item.value}</strong>}</div>
      <p>{item.detail}</p>
      {item.evidence.length > 0 && <nav aria-label={'Evidence for ' + item.title}>
        {item.evidence.map((entry, index) => <a key={index} href={`#report-block-${entry.block}`}>{entry.label}</a>)}
      </nav>}
    </li>)}</ul>
  </section>;
}

export function ReportEvidence({ block }: { block: Extract<Block, { type: 'table' }> }) {
  const [sort, setSort] = useState<Sort>();
  const rows = block.rows.map((row, index) => ({ row, index }));
  if (sort) rows.sort(({ row: a }, { row: b }) => {
    const first = a[sort.column];
    const second = b[sort.column];
    if (first === null || second === null) return Number(first === null) - Number(second === null);
    const comparison = typeof first === 'number' && typeof second === 'number' ? first - second
      : String(first).localeCompare(String(second), undefined, { numeric: true });
    return sort.descending ? -comparison : comparison;
  });
  return <section className="report-card">
    <h2>{block.title}</h2>
    <div className="report-table-scroll" tabIndex={0} role="region" aria-label={block.title}>
      <table className="report-table"><thead><tr>{block.columns.map((column, index) => {
        const active = sort?.column === index;
        const Icon = !active ? ArrowUpDown : sort.descending ? ArrowDown : ArrowUp;
        return <th key={index} scope="col" aria-sort={active ? sort.descending ? 'descending' : 'ascending' : undefined}>
          <button className="sort-button" type="button" onClick={() => setSort({ column: index, descending: active ? !sort.descending : false })}>
            {column} <Icon size={13} aria-hidden />
          </button>
        </th>;
      })}</tr></thead>
        <tbody>{rows.map(({ row, index }) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell ?? '—'}</td>)}</tr>)}</tbody>
      </table>
    </div>
  </section>;
}
