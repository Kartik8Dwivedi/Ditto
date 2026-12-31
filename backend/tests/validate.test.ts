import { describe, it, expect, vi } from 'vitest';

import type { Request, Response } from 'express';
import { z } from 'zod';

import validate, { type RequestValidationSchema } from '../src/Middlewares/validate.js';
import { ValidationError } from '../src/Utils/errors/AppError.js';

/**
 * validate() sits in front of every route that takes input and is the app's
 * input boundary: it parses each request part with a Zod schema and writes the
 * parsed (trimmed, coerced, stripped) value back onto the request so downstream
 * handlers receive clean data. These tests call the middleware directly on
 * plain request objects — no express app, no supertest.
 */
const invoke = (schema: RequestValidationSchema, req: Record<string, unknown>) => {
  const next = vi.fn();
  validate(schema)(req as unknown as Request, {} as Response, next);
  return next;
};

type ValidationDetail = { source: string; path: string; message: string };

const detailsOf = (next: ReturnType<typeof vi.fn>): ValidationDetail[] => {
  const err = next.mock.calls[0][0] as ValidationError;
  return err.details as ValidationDetail[];
};

describe('validate middleware', () => {
  it('writes the parsed body back: trims a string field and strips unknown keys', () => {
    const schema: RequestValidationSchema = {
      body: z.object({ owner: z.string().trim().min(1) }),
    };
    const req: Record<string, unknown> = {
      body: { owner: '  cline  ', unknownKey: 'strip me' },
    };

    const next = invoke(schema, req);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]).toHaveLength(0); // next() with no error
    expect(req.body).toEqual({ owner: 'cline' });
  });

  it('writes the parsed params back: z.coerce.number() turns a string into a number', () => {
    const schema: RequestValidationSchema = {
      params: z.object({ prNumber: z.coerce.number().int().positive() }),
    };
    const req: Record<string, unknown> = { params: { prNumber: '123' } };

    const next = invoke(schema, req);

    expect(next.mock.calls[0]).toHaveLength(0);
    expect(req.params).toEqual({ prNumber: 123 });
    expect(typeof (req.params as { prNumber: unknown }).prNumber).toBe('number');
  });

  it('writes parsed query values in place on req.query', () => {
    const schema: RequestValidationSchema = {
      query: z.object({
        page: z.coerce.number().int().positive(),
        tag: z.string().trim(),
      }),
    };
    const query: Record<string, unknown> = { page: '2', tag: '  release  ' };
    const req: Record<string, unknown> = { query };

    const next = invoke(schema, req);

    expect(next.mock.calls[0]).toHaveLength(0);
    // The parsed values land on the original object: validate() mutates
    // req.query in place rather than replacing it.
    expect(req.query).toBe(query);
    expect(query).toEqual({ page: 2, tag: 'release' });
  });

  it('collects issues from body and params into one ValidationError', () => {
    const schema: RequestValidationSchema = {
      body: z.object({ owner: z.string().trim().min(1) }),
      params: z.object({ prNumber: z.coerce.number().int().positive() }),
    };
    const req: Record<string, unknown> = {
      body: { owner: '   ' },
      params: { prNumber: 'abc' },
    };

    const next = invoke(schema, req);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(expect.any(ValidationError));
    const details = detailsOf(next);
    expect(details).toHaveLength(2);
    expect(details.map((issue) => issue.source)).toEqual(['body', 'params']);
    expect(details.find((issue) => issue.source === 'body')?.path).toBe('owner');
    expect(details.find((issue) => issue.source === 'params')?.path).toBe('prNumber');
  });

  it('reports a nested array failure with the dotted path', () => {
    const schema: RequestValidationSchema = {
      body: z.object({
        functions: z.array(z.object({ name: z.string().trim().min(1) })),
      }),
    };
    const req: Record<string, unknown> = {
      body: { functions: [{ name: 'ok' }, { name: '   ' }] },
    };

    const next = invoke(schema, req);

    expect(next).toHaveBeenCalledWith(expect.any(ValidationError));
    const details = detailsOf(next);
    expect(details).toHaveLength(1);
    expect(details[0].source).toBe('body');
    expect(details[0].path).toBe('functions.1.name');
  });

  it('leaves a source with no schema untouched', () => {
    const schema: RequestValidationSchema = {
      body: z.object({ owner: z.string().trim() }),
    };
    const params = { prNumber: '123' };
    const req: Record<string, unknown> = { body: { owner: ' cline ' }, params };

    const next = invoke(schema, req);

    expect(next.mock.calls[0]).toHaveLength(0);
    expect(req.body).toEqual({ owner: 'cline' });
    expect(req.params).toBe(params);
  });
});
