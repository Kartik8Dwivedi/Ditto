import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import mongoose from 'mongoose';
import type { NextFunction, Request, Response } from 'express';

/**
 * `errorHandler` is the API's last line of defence: it maps mongoose and
 * body-parser failures to the documented statuses, and it is the
 * information-disclosure boundary for anything we did not anticipate (the raw
 * message and the stack must not reach the client). These tests call the
 * middleware directly with a stubbed request and a response spy.
 */
const { mockConfig } = vi.hoisted(() => ({
  mockConfig: { IS_PRODUCTION: false },
}));
vi.mock('../src/Config/AppConfig.js', () => ({ default: mockConfig }));

import errorHandler, { notFoundHandler } from '../src/Middlewares/errorHandler.js';
import AppError, { NotFoundError } from '../src/Utils/errors/AppError.js';
import logger from '../src/Config/logger.js';

type ResSpy = {
  status: ReturnType<typeof vi.fn>;
  json: ReturnType<typeof vi.fn>;
};

const invoke = (err: unknown) => {
  const res: ResSpy = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  const req = { method: 'POST', originalUrl: '/api/v1/widgets' };
  errorHandler(
    err,
    req as unknown as Request,
    res as unknown as Response,
    next as unknown as NextFunction
  );
  return { res, next };
};

const bodyOf = (res: ResSpy) => res.json.mock.calls[0]![0] as Record<string, unknown>;

describe('errorHandler', () => {
  beforeAll(() => {
    logger.setSilent(true);
  });

  afterAll(() => {
    logger.setSilent(false);
  });

  beforeEach(() => {
    mockConfig.IS_PRODUCTION = false;
  });

  it('maps a mongoose CastError to 400 naming the invalid path', () => {
    const { res } = invoke(new mongoose.Error.CastError('ObjectId', 'not-an-id', 'userId'));

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: 'Invalid value for "userId"',
      stack: expect.any(String),
    });
  });

  it('maps a mongoose ValidationError to 422 with each path and message as details', () => {
    const err = new mongoose.Error.ValidationError();
    err.addError(
      'email',
      new mongoose.Error.ValidatorError({
        message: 'Path `email` is required.',
        path: 'email',
        type: 'required',
      })
    );
    err.addError(
      'age',
      new mongoose.Error.ValidatorError({
        message: 'Path `age` must be positive.',
        path: 'age',
        type: 'min',
      })
    );

    const { res } = invoke(err);

    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: 'Validation failed',
      details: [
        { path: 'email', message: 'Path `email` is required.' },
        { path: 'age', message: 'Path `age` must be positive.' },
      ],
      stack: expect.any(String),
    });
  });

  it('maps a MongoDB duplicate-key error to 409 naming the duplicated fields', () => {
    const err = Object.assign(new Error('E11000 duplicate key error'), {
      code: 11000,
      keyValue: { email: 'mario@example.com', username: 'mario' },
    });

    const { res } = invoke(err);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: 'Duplicate value for: email, username',
      stack: expect.any(String),
    });
  });

  it('maps a body-parser parse failure to 400 without echoing parser output', () => {
    const err = Object.assign(new SyntaxError('Unexpected token } in JSON at position 5'), {
      type: 'entity.parse.failed',
    });

    const { res } = invoke(err);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: 'Malformed JSON in request body',
      stack: expect.any(String),
    });
  });

  it("uses an AppError's own status, message and details", () => {
    const { res } = invoke(new AppError('Too many attempts', 429, { retryAfterSeconds: 30 }));

    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: 'Too many attempts',
      details: { retryAfterSeconds: 30 },
      stack: expect.any(String),
    });
  });

  it('omits details for an AppError that has none', () => {
    const { res } = invoke(new NotFoundError('Widget not found'));

    expect(res.status).toHaveBeenCalledWith(404);
    const body = bodyOf(res);
    expect(body).toEqual({
      success: false,
      message: 'Widget not found',
      stack: expect.any(String),
    });
  });

  it('masks an unexpected error as 500 Internal server error and does not leak its message', () => {
    const err = new Error('connect ECONNREFUSED 10.0.0.5:27017');
    const { res } = invoke(err);

    expect(res.status).toHaveBeenCalledWith(500);
    const body = bodyOf(res);
    expect(body).toEqual({
      success: false,
      message: 'Internal server error',
      stack: err.stack,
    });
    expect(body).not.toHaveProperty('details');
  });

  it('treats a thrown non-Error value as an unexpected 500 without a stack', () => {
    const { res } = invoke('boom');

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ success: false, message: 'Internal server error' });
  });

  describe('when IS_PRODUCTION is true', () => {
    beforeEach(() => {
      mockConfig.IS_PRODUCTION = true;
    });

    it('omits the stack for an unexpected error but still masks the message', () => {
      const { res } = invoke(new Error('connect ECONNREFUSED 10.0.0.5:27017'));

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: 'Internal server error',
      });
    });

    it('omits the stack for an AppError and keeps its details', () => {
      const { res } = invoke(new AppError('Too many attempts', 429, { retryAfterSeconds: 30 }));

      expect(res.status).toHaveBeenCalledWith(429);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: 'Too many attempts',
        details: { retryAfterSeconds: 30 },
      });
    });
  });
});

describe('notFoundHandler', () => {
  it('forwards a NotFoundError naming the method and URL to next', () => {
    const next = vi.fn();
    const req = { method: 'GET', originalUrl: '/api/v1/nope' };
    notFoundHandler(req as unknown as Request, {} as Response, next as unknown as NextFunction);

    expect(next).toHaveBeenCalledTimes(1);
    const forwarded = next.mock.calls[0]![0] as Error;
    expect(forwarded).toBeInstanceOf(NotFoundError);
    expect(forwarded.message).toBe('Route not found: GET /api/v1/nope');
  });
});
