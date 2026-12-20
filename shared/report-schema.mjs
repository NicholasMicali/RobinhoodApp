import { z } from 'zod';
import { assetSchema } from './asset-schema.mjs';

export const recordId = z.uuid();
const short = z.string().trim().min(1).max(160);
const cell = z.union([z.string().max(2000), z.number(), z.null()]);
const dataFormat = z.enum(['number', 'usd', 'percent']);
const chart = z.object({
  type: z.literal('chart'),
  title: short,
  description: z.string().max(800).optional(),
  variant: z.enum(['bar', 'line', 'donut']),
  format: dataFormat.default('number'),
  points: z.array(z.object({ label: short, value: z.number() })).min(1).max(120),
}).superRefine((value, context) => {
  if (value.variant === 'donut' && (value.points.some(point => point.value < 0) || !value.points.some(point => point.value > 0))) {
    context.addIssue({ code: 'custom', path: ['points'], message: 'A donut needs nonnegative values and at least one positive value' });
  }
});

export const projectionSchema = z.object({
  type: z.literal('projection'),
  title: short,
  startingBalance: z.number().min(0).max(100_000_000),
  monthlyContribution: z.number().min(0).max(1_000_000),
  years: z.number().int().min(1).max(30),
  rates: z.array(z.number().min(-90).max(50)).min(2).max(4),
  targets: z.array(z.object({ label: short, amount: z.number().positive().max(100_000_000) })).min(1).max(4),
});

export const valuationSchema = z.object({
  type: z.literal('valuation'),
  title: short,
  symbol: z.string().trim().max(24),
  period: z.enum(['NTM', 'Next fiscal year', 'Custom']),
  referencePrice: z.number().positive().max(1_000_000).nullable(),
  eps: z.array(z.number().min(-100_000).max(100_000)).length(3),
  multiples: z.array(z.number().positive().max(1000)).length(3),
  inputNote: z.string().trim().max(400),
});

const block = z.discriminatedUnion('type', [
  z.object({ type: z.literal('markdown'), markdown: z.string().min(1).max(60000) }),
  z.object({
    type: z.literal('metrics'),
    items: z.array(z.object({ label: short, value: short, detail: z.string().max(300).optional() })).min(1).max(8),
  }),
  z.object({
    type: z.literal('table'), title: short, columns: z.array(short).min(1).max(12),
    rows: z.array(z.array(cell).max(12)).max(500),
  }).superRefine((value, context) => {
    if (value.rows.some(row => row.length !== value.columns.length)) {
      context.addIssue({ code: 'custom', path: ['rows'], message: 'Every row must match the number of columns' });
    }
  }),
  chart,
  z.object({
    type: z.literal('comparison-chart'),
    title: short,
    description: z.string().max(800).optional(),
    variant: z.enum(['bar', 'line']),
    format: dataFormat.default('number'),
    series: z.array(short).min(2).max(6),
    rows: z.array(z.object({
      label: short,
      values: z.array(z.number().nullable()).min(2).max(6),
    })).min(1).max(250),
  }).superRefine(({ series, rows }, context) => {
    if (new Set(series).size !== series.length) context.addIssue({ code: 'custom', path: ['series'], message: 'Series names must be distinct.' });
    if (rows.some(row => row.values.length !== series.length)) context.addIssue({ code: 'custom', path: ['rows'], message: 'Each row needs one value per series.' });
    if (!rows.some(row => row.values.some(value => value !== null))) context.addIssue({ code: 'custom', path: ['rows'], message: 'Include at least one numeric value.' });
  }),
  z.object({
    type: z.literal('findings'),
    title: short,
    items: z.array(z.object({
      title: short,
      detail: z.string().trim().min(1).max(1200),
      value: short.optional(),
      tone: z.enum(['neutral', 'positive', 'attention']).default('neutral'),
      evidence: z.array(z.object({ label: short, block: z.number().int().min(1).max(30) })).max(4).default([]),
    })).min(1).max(8),
  }),
  projectionSchema,
  valuationSchema,
]);

const draft = z.object({
  title: short,
  summary: z.string().trim().max(500).default(''),
  tags: z.array(short).max(12).default([]),
  assets: z.array(assetSchema).max(24).default([]),
  snapshotIds: z.array(recordId).max(12).default([]),
  sources: z.array(z.object({
    title: short, url: z.url({ protocol: /^https?$/ }), accessedOn: z.iso.date().optional(),
  })).max(30).default([]),
  blocks: z.array(block).min(1).max(30),
});
function evidenceLinks(report, context) {
  report.blocks.forEach((block, index) => {
    if (block.type !== 'findings') return;
    block.items.forEach((item, itemIndex) => item.evidence.forEach((link, linkIndex) => {
      if (link.block > report.blocks.length || link.block === index + 1) context.addIssue({
        code: 'custom', path: ['blocks', index, 'items', itemIndex, 'evidence', linkIndex, 'block'],
        message: 'Evidence must reference a different block in this report.',
      });
    }));
  });
}

export const reportDraftSchema = draft.superRefine(evidenceLinks);
export const reportSchema = draft.extend({
  id: recordId,
  createdAt: z.iso.datetime(),
  editedAt: z.iso.datetime(),
  pinnedAt: z.iso.datetime().nullable().default(null),
  snapshots: z.array(z.object({ id: recordId, capturedAt: z.iso.datetime(), datasets: z.array(short) })),
}).superRefine(evidenceLinks);
