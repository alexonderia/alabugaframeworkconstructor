import { z } from 'zod';
const length = z.number().finite().min(0).max(1000000);
const rectSchema = z.strictObject({
  x: length,
  y: length,
  width: length.positive(),
  height: length.positive(),
});
const frameSchema = z.strictObject({
  width: length.positive(),
  height: length.positive(),
  widgets: z.record(z.string(), rectSchema),
});
export const adaptiveLayoutsSchema = z.record(
  z.string(),
  z.strictObject({ tablet: frameSchema.optional(), mobile: frameSchema.optional() }),
);
