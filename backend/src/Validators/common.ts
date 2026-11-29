import { z } from 'zod';

/** Reusable Mongo ObjectId validator. */
export const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');
