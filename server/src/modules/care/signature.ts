import { signatureLooksReal } from '@oto/shared';
import { z } from 'zod';

const coord = z.number().finite();

/**
 * A signature drawn on the screen: strokes of points in the pad's coordinates (kept small: about 6,000 points).
 * A finger that slid past the edge of the box is brought back onto the edge, so the signature always fits its box.
 */
export const SignatureInput = z
  .object({
    width: z.number().positive().max(4000),
    height: z.number().positive().max(4000),
    strokes: z.array(z.array(z.tuple([coord, coord])).max(2000)).min(1).max(200),
  })
  .transform((s) => ({
    width: s.width,
    height: s.height,
    strokes: s.strokes
      .map((st) => st.map(([x, y]) => [Math.min(Math.max(x, 0), s.width), Math.min(Math.max(y, 0), s.height)] as [number, number]))
      .filter((st) => st.length > 0),
  }))
  .refine((s) => s.strokes.flat().length <= 6000, { message: 'The signature is too long' })
  .refine(signatureLooksReal, { message: 'Ask the patient to sign in the box' });
