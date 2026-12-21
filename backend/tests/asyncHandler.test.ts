import { describe, expect, it, vi } from 'vitest';

import type { NextFunction, Request, Response } from 'express';

import asyncHandler, { type AsyncRequestHandler } from '../src/Middlewares/asyncHandler.js';
import { NotFoundError } from '../src/Utils/errors/AppError.js';

async function invoke(
  handler: AsyncRequestHandler,
  req = {} as Request,
  res = {} as Response,
  next = vi.fn(),
) {
  await (asyncHandler(handler)(req, res, next as unknown as NextFunction) as unknown as Promise<void>);
  return { req, res, next };
}

describe('asyncHandler', () => {
  it('forwards a rejected NotFoundError to next as the same instance', async () => {
    const error = new NotFoundError('Widget not found');
    const { next } = await invoke(vi.fn(async () => {
      throw error;
    }));

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]![0]).toBe(error);
  });

  it('forwards a non-Error rejection unchanged', async () => {
    const reason = 'boom';
    const { next } = await invoke(vi.fn(async () => {
      throw reason;
    }));

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]![0]).toBe(reason);
  });

  it('does not call next when the handler resolves', async () => {
    const { next } = await invoke(vi.fn(async () => 'ok'));

    expect(next).not.toHaveBeenCalled();
  });

  it('passes the same req, res and next objects to the wrapped handler', async () => {
    const handler = vi.fn(async (_req: Request, _res: Response, _next: NextFunction) => undefined);
    const req = { method: 'GET' } as unknown as Request;
    const res = { statusCode: 200 } as unknown as Response;
    const next = vi.fn();

    await invoke(handler, req, res, next);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]![0]).toBe(req);
    expect(handler.mock.calls[0]![1]).toBe(res);
    expect(handler.mock.calls[0]![2]).toBe(next);
  });

  it('treats a synchronous return as resolved without calling next', async () => {
    const handler = vi.fn(() => 'value') as unknown as AsyncRequestHandler;
    const { next } = await invoke(handler);

    expect(next).not.toHaveBeenCalled();
  });
});
