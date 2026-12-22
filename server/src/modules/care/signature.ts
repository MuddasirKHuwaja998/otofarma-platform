import { signatureLooksReal } from '@oto/shared';
import { z } from 'zod';

/** A signature drawn on the screen: strokes of points in the pad's coordinates (kept small: about 4,000 points). */
export const SignatureInput = z
  .object({
    width: z.number().positive().max(4000),
    height: z.number().positive().max(4000),
    strokes: z.array(z.array(z.tuple([z.number().min(-10).max(4010), z.number().min(-10).max(4010)])).max(2000)).min(1).max(200),
  })
  .refine((s) => s.strokes.flat().length <= 6000, { message: 'The signature is too long' })
  .refine(signatureLooksReal, { message: 'Ask the patient to sign in the box' });

