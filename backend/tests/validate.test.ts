import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { validate } from '../src/Middlewares/validate.js';
import { ValidationError } from '../src/Utils/errors/AppError.js';

interface ValidationIssue {
  source: string;
  path: string;
  message: string;
}

type MockFn = {
  mock: { calls: unknown[][] };
};

type Schema = Parameters<typeof validate>[0];

function run(schema: Schema, req: Partial<Request>) {
  const next = vi.fn();
  const request = req as unknown as Request;
  validate(schema)(
    request,
    {} as unknown as Response,
    next as unknown as NextFunction,
  );
  return { next, req: request };
}

function errorFrom(next: MockFn) {
  return next.mock.calls[0][0] as ValidationError;
}

function detailsOf(error: ValidationError) {
  return error.details as ValidationIssue[];
}

describe('validate', () => {
  it('writes the trimmed, stripped body back and calls next with no args', () => {
    const schema = { body: z.object({ name: z.string().trim().min(1) }) };
    const { next, req } = run(schema, {
      body: { name: '  cline  ', extra: 'drop me' },
    });

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]).toHaveLength(0);
    expect(req.body).toEqual({ name: 'cline' });
  });

  it('writes coerced params back', () => {
    const schema = {
      params: z.object({ prNumber: z.coerce.number().int().positive() }),
    };
    const { next, req } = run(schema, { params: { prNumber: '123' } });

    expect(next.mock.calls[0]).toHaveLength(0);
    expect(req.params).toEqual({ prNumber: 123 });
  });

  it('mutates req.query in place with the parsed values', () => {
    const schema = {
      query: z.object({
        q: z.string().trim(),
        page: z.coerce.number().int().positive(),
      }),
    };
    const query = { q: '  ditto  ', page: '2' };
    const { next, req } = run(schema, { query });

    expect(next.mock.calls[0]).toHaveLength(0);
    expect(req.query).toBe(query);
    expect(req.query).toEqual({ q: 'ditto', page: 2 });
  });

  it('aggregates body and params failures into one ValidationError', () => {
    const schema = {
      body: z.object({ name: z.string().min(1) }),
      params: z.object({ id: z.string().min(1) }),
    };
    const { next } = run(schema, {
      body: { name: '' },
      params: { id: '' },
    });

    expect(next).toHaveBeenCalledTimes(1);
    const error = errorFrom(next);
    expect(error).toBeInstanceOf(ValidationError);
    const details = detailsOf(error);
    expect(details).toHaveLength(2);
    expect(details.map((issue) => issue.source)).toEqual(['body', 'params']);
  });

  it('joins nested and array paths with dots', () => {
    const schema = {
      body: z.object({
        functions: z.array(z.object({ name: z.string().min(1) })),
      }),
    };
    const { next } = run(schema, {
      body: { functions: [{ name: '' }] },
    });

    const details = detailsOf(errorFrom(next));
    expect(details).toHaveLength(1);
    expect(details[0].path).toBe('functions.0.name');
  });

  it('leaves a source with no schema untouched', () => {
    const schema = { body: z.object({ name: z.string().min(1) }) };
    const params = { id: 'original' };
    const { next, req } = run(schema, {
      body: { name: 'ok' },
      params,
    });

    expect(next.mock.calls[0]).toHaveLength(0);
    expect(req.params).toBe(params);
  });
});
