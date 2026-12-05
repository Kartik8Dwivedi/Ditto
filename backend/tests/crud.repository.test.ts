import { describe, expect, it, vi } from 'vitest';
import type { Model, UpdateQuery } from 'mongoose';
import { CrudRepository } from '../src/Repository/crud.repository.js';
import { NotFoundError } from '../src/Utils/errors/AppError.js';

interface TestDoc {
  _id: string;
  name: string;
  createdAt: Date;
}

class TestRepository extends CrudRepository<TestDoc> {}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function execWith<T>(value: T) {
  return { exec: vi.fn().mockResolvedValue(value) };
}

function createModel(options: { items?: TestDoc[]; total?: number } = {}) {
  const items = options.items ?? [];
  const total = options.total ?? items.length;
  const findExec = vi.fn().mockResolvedValue(items);
  const findLimit = vi.fn().mockReturnValue({ exec: findExec });
  const findSkip = vi.fn().mockReturnValue({ limit: findLimit });
  const findSort = vi.fn().mockReturnValue({ skip: findSkip });
  const find = vi.fn().mockReturnValue({ sort: findSort });
  const countExec = vi.fn().mockResolvedValue(total);
  const countDocuments = vi.fn().mockReturnValue({ exec: countExec });
  const model = {
    modelName: 'TestDoc',
    create: vi.fn(),
    findById: vi.fn(),
    findOne: vi.fn(),
    find,
    countDocuments,
    findByIdAndUpdate: vi.fn(),
    findByIdAndDelete: vi.fn(),
  };
  return {
    model,
    find,
    findSort,
    findSkip,
    findLimit,
    findExec,
    countDocuments,
    countExec,
  };
}

type FakeModel = ReturnType<typeof createModel>;

function createRepository(setup: FakeModel) {
  return new TestRepository(setup.model as unknown as Model<TestDoc>);
}

const doc: TestDoc = {
  _id: '507f1f77bcf86cd799439011',
  name: 'first',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

describe('CrudRepository', () => {
  it('throws when instantiated directly', () => {
    const setup = createModel();
    const Direct = CrudRepository as unknown as new (
      model: Model<TestDoc>,
    ) => CrudRepository<TestDoc>;

    expect(() =>
      new Direct(setup.model as unknown as Model<TestDoc>),
    ).toThrow('CrudRepository is abstract and must be extended.');
  });

  it('instantiates fine through a subclass', () => {
    expect(() => createRepository(createModel())).not.toThrow();
  });

  it('create delegates to the model and returns the document', async () => {
    const setup = createModel();
    const repo = createRepository(setup);
    setup.model.create.mockResolvedValue(doc);

    await expect(repo.create({ name: 'first' })).resolves.toEqual(doc);
    expect(setup.model.create).toHaveBeenCalledWith({ name: 'first' });
  });

  it('findByIdOrFail returns the document when found', async () => {
    const setup = createModel();
    const repo = createRepository(setup);
    setup.model.findById.mockReturnValue(execWith(doc));

    await expect(repo.findByIdOrFail(doc._id)).resolves.toEqual(doc);
    expect(setup.model.findById).toHaveBeenCalledWith(doc._id);
  });

  it('findByIdOrFail throws NotFoundError naming the model', async () => {
    const setup = createModel();
    const repo = createRepository(setup);
    setup.model.findById.mockReturnValue(execWith(null));

    let caught: unknown;
    try {
      await repo.findByIdOrFail('missing');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(NotFoundError);
    expect((caught as Error).message).toContain('TestDoc');
  });

  it('findOne returns the document found by filter', async () => {
    const setup = createModel();
    const repo = createRepository(setup);
    setup.model.findOne.mockReturnValue(execWith(doc));

    await expect(repo.findOne({ name: 'first' })).resolves.toEqual(doc);
    expect(setup.model.findOne).toHaveBeenCalledWith({ name: 'first' });
  });

  it('update passes { new: true, runValidators: true }', async () => {
    const setup = createModel();
    const repo = createRepository(setup);
    const updated = { ...doc, name: 'updated' };
    const data = { name: 'updated' } as UpdateQuery<TestDoc>;
    setup.model.findByIdAndUpdate.mockReturnValue(execWith(updated));

    await expect(repo.update(doc._id, data)).resolves.toEqual(updated);
    expect(setup.model.findByIdAndUpdate).toHaveBeenCalledWith(doc._id, data, {
      new: true,
      runValidators: true,
    });
  });

  it('update throws NotFoundError when the document is missing', async () => {
    const setup = createModel();
    const repo = createRepository(setup);
    const data = { name: 'updated' } as UpdateQuery<TestDoc>;
    setup.model.findByIdAndUpdate.mockReturnValue(execWith(null));

    await expect(repo.update(doc._id, data)).rejects.toThrow(
      'TestDoc not found',
    );
  });

  it('destroy returns the deleted document', async () => {
    const setup = createModel();
    const repo = createRepository(setup);
    setup.model.findByIdAndDelete.mockReturnValue(execWith(doc));

    await expect(repo.destroy(doc._id)).resolves.toEqual(doc);
    expect(setup.model.findByIdAndDelete).toHaveBeenCalledWith(doc._id);
  });

  it('destroy throws NotFoundError when the document is missing', async () => {
    const setup = createModel();
    const repo = createRepository(setup);
    setup.model.findByIdAndDelete.mockReturnValue(execWith(null));

    await expect(repo.destroy(doc._id)).rejects.toThrow('TestDoc not found');
  });

  it('findAll defaults to page 1, limit 20, newest first', async () => {
    const setup = createModel({ items: [doc], total: 1 });
    const repo = createRepository(setup);

    const result = await repo.findAll();

    expect(setup.findSort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(setup.findSkip).toHaveBeenCalledWith(0);
    expect(setup.findLimit).toHaveBeenCalledWith(20);
    expect(result).toEqual({
      items: [doc],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
  });

  it('findAll skips (page - 1) * limit and reports totalPages', async () => {
    const setup = createModel({ items: [], total: 25 });
    const repo = createRepository(setup);

    const result = await repo.findAll({}, { page: 3, limit: 10 });

    expect(setup.findSkip).toHaveBeenCalledWith(20);
    expect(setup.findLimit).toHaveBeenCalledWith(10);
    expect(result.meta).toEqual({
      page: 3,
      limit: 10,
      total: 25,
      totalPages: 3,
    });
  });

  it('findAll reports 1 page, not 0, for an empty collection', async () => {
    const setup = createModel({ items: [], total: 0 });
    const repo = createRepository(setup);

    const result = await repo.findAll();

    expect(result.meta).toEqual({
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 1,
    });
  });

  it('findAll starts the find and the count together', async () => {
    const setup = createModel({ items: [doc], total: 1 });
    const repo = createRepository(setup);
    const findDeferred = deferred<TestDoc[]>();
    const countDeferred = deferred<number>();
    setup.findExec.mockImplementation(() => findDeferred.promise);
    setup.countExec.mockImplementation(() => countDeferred.promise);

    const pending = repo.findAll();
    expect(setup.find).toHaveBeenCalled();
    expect(setup.countDocuments).toHaveBeenCalled();

    findDeferred.resolve([doc]);
    countDeferred.resolve(1);
    await expect(pending).resolves.toEqual({
      items: [doc],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
  });
});
