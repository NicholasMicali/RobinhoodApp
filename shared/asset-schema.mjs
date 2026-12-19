import { z } from 'zod';

export const assetSymbol = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9./_$^-]{0,31}$/);
export const assetSchema = z.object({ kind: z.enum(['equity', 'crypto']), symbol: assetSymbol });
export const thesisSchema = z.object({
  thesis: z.string().trim().max(4000),
  strengthens: z.string().trim().max(2500),
  weakens: z.string().trim().max(2500),
  checkpoint: z.string().trim().max(2500),
  reviewDate: z.iso.date().nullable(),
});
