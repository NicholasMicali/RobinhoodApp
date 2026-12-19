import { z } from 'zod';
import { projectionSchema, recordId, valuationSchema } from './report-schema.mjs';

export const analysisDraftSchema = z.object({
  title: z.string().trim().min(1).max(160),
  block: z.discriminatedUnion('type', [projectionSchema, valuationSchema]),
});

export const analysisSchema = analysisDraftSchema.extend({
  id: recordId,
  createdAt: z.iso.datetime(),
  editedAt: z.iso.datetime(),
});
