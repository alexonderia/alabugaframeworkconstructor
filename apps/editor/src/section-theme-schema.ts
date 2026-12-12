import { z } from 'zod';

const color = z.string().regex(/^#[\da-fA-F]{6}$/);
export const sectionStyleSchema = z.strictObject({
  background: color.optional(),
  color: color.optional(),
  muted: color.optional(),
  accent: color.optional(),
  family: z.enum(['body', 'heading', 'arial', 'georgia', 'monospace']).optional(),
  face: z.enum(['regular', 'bold', 'italic']).optional(),
  heading: z.number().min(8).max(160).optional(),
  body: z.number().min(8).max(160).optional(),
  caption: z.number().min(8).max(160).optional(),
  lineHeight: z.number().min(0.8).max(3).optional(),
  letterSpacing: z.number().min(-4).max(20).optional(),
  padding: z.enum(['none', 'compact', 'normal', 'spacious']).optional(),
  surface: z.enum(['plain', 'card']).optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
});
export type SectionStyle = z.infer<typeof sectionStyleSchema>;
