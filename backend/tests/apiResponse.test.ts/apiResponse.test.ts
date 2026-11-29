import { describe, expect, it, vi } from 'vitest';
import type { Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { ApiResponse, sendSuccess } from '../src/Utils/ApiResponse.js';

type MockFn = {
  mock: { calls: unknown[][] };
};

function createRes() {
  const sentinel = {} as unknown as Response;
  const status = vi.fn().mockReturnThis();
  const json = vi.fn().mockReturnValue(sentinel);
  const res = { status, json } as unknown as Response;
  return { res, sentinel, status, json };
}

function serialisedBody(json: MockFn) {
  const payload = json.mock.calls[0][0] as ApiResponse<unknown>;
  return JSON.parse(JSON.stringify(payload)) as {
    success: unknown;
    message: unknown;
    data: unknown;
    meta?: unknown;
  };
}

describe('sendSuccess / ApiResponse', () => {
  it('sets success to true on the serialised body', () => {
    const { res, json } = createRes();

    sendSuccess(res, { data: { id: '1' } });

    expect(serialisedBody(json).success).toBe(true);
  });

  it('defaults to status 200 and message "Success"', () => {
    const { res, json, status } = createRes();

    sendSuccess(res, { data: 'ok' });

    expect(status).toHaveBeenCalledWith(StatusCodes.OK);
    expect(serialisedBody(json).message).toBe('Success');
  });

  it('keeps a falsy data value and sends null when data is missing', () => {
    const withZero = createRes();
    sendSuccess(withZero.res, { data: 0 });
    expect(serialisedBody(withZero.json).data).toBe(0);

    const withoutData = createRes();
    sendSuccess(withoutData.res, {});
    const body = serialisedBody(withoutData.json);
    expect(body.data).toBeNull();
    expect(body).toHaveProperty('data');
  });

  it('honours an explicit statusCode', () => {
    const { res, status } = createRes();

    sendSuccess(res, {
      statusCode: StatusCodes.ACCEPTED,
      data: { prAnalysisId: 'abc' },
    });

    expect(status).toHaveBeenCalledWith(StatusCodes.ACCEPTED);
  });

  it('omits meta from the serialised body when it is not passed', () => {
    const { res, json } = createRes();

    sendSuccess(res, { data: 'ok' });

    expect(serialisedBody(json)).not.toHaveProperty('meta');
  });

  it('includes meta in the serialised body when it is passed', () => {
    const { res, json } = createRes();

    sendSuccess(res, { data: 'ok', meta: { total: 1 } });

    expect(serialisedBody(json).meta).toEqual({ total: 1 });
  });

  it('returns whatever res.json() returned', () => {
    const { res, sentinel } = createRes();

    expect(sendSuccess(res, { data: 'ok' })).toBe(sentinel);
  });
});
