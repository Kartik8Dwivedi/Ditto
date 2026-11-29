import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import asyncHandler, { type AsyncRequestHandler } from '../src/Middlewares/asyncHandler.js';
import { NotFoundError } from '../src/Utils/errors/AppError.js';

// على غرار backend/tests/requireTaskSecret.test.ts: كائنات req/res مزيفة
// تُمرَّر عبر as unknown as، ومساعد invoke، وتأكيدات next.mock.calls[0].
// الفرق الوحيد أن هذا الوسيط غير متزامن، فيجب انتظار الوعد الذي يعيده.
async function invoke(handler: AsyncRequestHandler) {
  const req = { ip: '127.0.0.1' } as unknown as Request;
  const res = {} as unknown as Response;
  const next = vi.fn();
  await asyncHandler(handler)(req, res, next as unknown as NextFunction);
  return { req, res, next };
}

describe('asyncHandler', () => {
  it('المعالج المرفوض بـ NotFoundError يصل إلى next بنفس الكائن', async () => {
    const error = new NotFoundError('Resource not found');
    const handler = vi.fn().mockRejectedValue(error);
    const { next } = await invoke(handler as unknown as AsyncRequestHandler);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toBe(error);
  });

  it('المعالج المرفوض بقيمة ليست خطأ تُمرَّر كما هي دون تغليف', async () => {
    const handler = vi.fn().mockRejectedValue('boom');
    const { next } = await invoke(handler as unknown as AsyncRequestHandler);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toBe('boom');
  });

  it('المعالج الناجح لا يستدعي next أبدا', async () => {
    const handler = vi.fn().mockResolvedValue(undefined);
    const { next } = await invoke(handler as unknown as AsyncRequestHandler);
    expect(next).not.toHaveBeenCalled();
  });

  it('يُمرَّر req و res و next كما هي إلى المعالج المغلف', async () => {
    const handler = vi.fn().mockResolvedValue(undefined);
    const { req, res, next } = await invoke(handler as unknown as AsyncRequestHandler);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(req, res, next);
  });

  it('المعالج الذي يعيد قيمة غير وعد لا يرمي ولا يستدعي next', async () => {
    const handler = (() => 'x') as unknown as AsyncRequestHandler;
    const { next } = await invoke(handler);
    expect(next).not.toHaveBeenCalled();
  });
});
