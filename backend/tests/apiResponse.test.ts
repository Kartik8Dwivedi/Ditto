import { describe, it, expect, vi } from 'vitest';
import { StatusCodes } from 'http-status-codes';
import type { Response } from 'express';

import { sendSuccess, type SendSuccessOptions } from '../src/Utils/ApiResponse.js';

/**
 * Every successful response uses this envelope, and both the web app and the
 * GitHub Action refuse a response whose `success` is not exactly true. These
 * tests pin the wire shape so it cannot drift silently.
 */
const invoke = (options?: SendSuccessOptions) => {
  const sentinel = {} as Response;
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnValue(sentinel),
  } as unknown as Response;
  const returned = sendSuccess(res, options);
  const status = (res.status as ReturnType<typeof vi.fn>).mock.calls[0][0];
  const body = (res.json as ReturnType<typeof vi.fn>).mock.calls[0][0];
  // What actually goes over the wire.
  const wire = JSON.parse(JSON.stringify(body));
  return { returned, sentinel, status, wire };
};

describe('sendSuccess envelope', () => {
  it('serialises success as true', () => {
    expect(invoke({ data: { id: 1 } }).wire.success).toBe(true);
  });

  it('defaults to status 200 and the Success message', () => {
    const { status, wire } = invoke();
    expect(status).toBe(StatusCodes.OK);
    expect(wire.message).toBe('Success');
  });

  it('keeps falsy data and sends null when data is missing', () => {
    expect(invoke({ data: 0 }).wire.data).toBe(0);
    expect(invoke({ data: false }).wire.data).toBe(false);
    expect(invoke({ data: '' }).wire.data).toBe('');
    const { wire } = invoke({});
    expect('data' in wire).toBe(true);
    expect(wire.data).toBeNull();
  });

  it('honours an explicit status code', () => {
    expect(invoke({ statusCode: StatusCodes.ACCEPTED, data: {} }).status).toBe(
      StatusCodes.ACCEPTED
    );
  });

  it('omits meta from the wire body unless it is passed', () => {
    expect('meta' in invoke({ data: {} }).wire).toBe(false);
    expect(invoke({ data: {}, meta: { page: 2 } }).wire.meta).toEqual({ page: 2 });
  });

  it('returns whatever res.json returns', () => {
    const { returned, sentinel } = invoke({ data: {} });
    expect(returned).toBe(sentinel);
  });
});
