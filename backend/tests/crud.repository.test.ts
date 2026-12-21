import type { Model } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';

import CrudRepository from '../src/Repository/crud.repository.js';
import { NotFoundError } from '../src/Utils/errors/AppError.js';

/**
 * The shared base class every repository inherits from. These tests pin its
 * own logic — the abstract guard, the not-found messages, the update options
 * that Mongoose does not default to, and the pagination arithmetic — against a
 * fake Mongoose-shaped model, so no database is involved.
 */

interface FakeDoc {
  _id: string;
  name: string;
}

const ID = '64b7f0c2a1b2c3d4e5f60718';

function makeHarness() {
  const doc: FakeDoc = { _id: ID, name: 'widget' };

  const create = vi.fn<(data: Partial<FakeDoc>) => Promise<FakeDoc>>().mockResolvedValue(doc);

  const findByIdExec = vi.fn<() => Promise<FakeDoc | null>>().mockResolvedValue(doc);
  const findById = vi.fn<(id: string) => { exec: typeof findByIdExec }>(() => ({
    exec: findByIdExec,
  }));

  const findOneExec = vi.fn<() => Promise<FakeDoc | null>>().mockResolvedValue(doc);
  const findOne = vi.fn<(filter: unknown) => { exec: typeof findOneExec }>(() => ({
    exec: findOneExec,
  }));

  const findExec = vi.fn<() => Promise<FakeDoc[]>>().mockResolvedValue([doc]);
  const limit = vi.fn<(limit: number) => { exec: typeof findExec }>(() => ({ exec: findExec }));
  const skip = vi.fn<(skip: number) => { limit: typeof limit }>(() => ({ limit }));
  const sort = vi.fn<(sort: unknown) => { skip: typeof skip }>(() => ({ skip }));
  const find = vi.fn<(filter: unknown) => { sort: typeof sort }>(() => ({ sort }));

  const countExec = vi.fn<() => Promise<number>>().mockResolvedValue(1);
  const countDocuments = vi.fn<(filter: unknown) => { exec: typeof countExec }>(() => ({
    exec: countExec,
  }));

  const updateExec = vi.fn<() => Promise<FakeDoc | null>>().mockResolvedValue(doc);
  const findByIdAndUpdate = vi.fn<
    (id: string, data: unknown, options: unknown) => { exec: typeof updateExec }
  >(() => ({ exec: updateExec }));

  const deleteExec = vi.fn<() => Promise<FakeDoc | null>>().mockResolvedValue(doc);
  const findByIdAndDelete = vi.fn<(id: string) => { exec: typeof deleteExec }>(() => ({
    exec: deleteExec,
  }));

  const model = {
    modelName: 'Widget',
    create,
    findById,
    findOne,
    find,
    countDocuments,
    findByIdAndUpdate,
    findByIdAndDelete,
  } as unknown as Model<FakeDoc>;

  class WidgetRepository extends CrudRepository<FakeDoc> {}

  return {
    doc,
    repo: new WidgetRepository(model),
    spies: {
      create,
      findById,
      findByIdExec,
      findOne,
      findOneExec,
      find,
      sort,
      skip,
      limit,
      findExec,
      countDocuments,
      countExec,
      findByIdAndUpdate,
      updateExec,
      findByIdAndDelete,
      deleteExec,
    },
  };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the promise to reject');
}

describe('CrudRepository abstract guard', () => {
  it('refuses to be instantiated directly', () => {
    const Direct = CrudRepository as unknown as new (
      model: Model<FakeDoc>
    ) => CrudRepository<FakeDoc>;
    expect(() => new Direct(null as unknown as Model<FakeDoc>)).toThrow(
      'CrudRepository is abstract and must be extended.'
    );
  });

  it('instantiates through a subclass', () => {
    const { repo } = makeHarness();
    expect(repo).toBeInstanceOf(CrudRepository);
  });
});

describe('CrudRepository.create', () => {
  it('hands the data to the model and returns the created document', async () => {
    const { repo, spies, doc } = makeHarness();
    const data = { name: 'widget' };

    await expect(repo.create(data)).resolves.toBe(doc);
    expect(spies.create).toHaveBeenCalledWith(data);
  });
});

describe('CrudRepository.findById', () => {
  it('returns the document when found', async () => {
    const { repo, spies, doc } = makeHarness();

    await expect(repo.findById(ID)).resolves.toBe(doc);
    expect(spies.findById).toHaveBeenCalledWith(ID);
  });

  it('returns null when missing', async () => {
    const { repo, spies } = makeHarness();
    spies.findByIdExec.mockResolvedValue(null);

    await expect(repo.findById(ID)).resolves.toBeNull();
  });
});

describe('CrudRepository.findByIdOrFail', () => {
  it('returns the document when found', async () => {
    const { repo, doc } = makeHarness();

    await expect(repo.findByIdOrFail(ID)).resolves.toBe(doc);
  });

  it('throws NotFoundError naming the model when missing', async () => {
    const { repo, spies } = makeHarness();
    spies.findByIdExec.mockResolvedValue(null);

    const error = await rejection(repo.findByIdOrFail(ID));

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ message: 'Widget not found', statusCode: 404 });
  });
});

describe('CrudRepository.findOne', () => {
  it('queries with the filter and returns the document', async () => {
    const { repo, spies, doc } = makeHarness();
    const filter = { name: 'widget' };

    await expect(repo.findOne(filter)).resolves.toBe(doc);
    expect(spies.findOne).toHaveBeenCalledWith(filter);
  });

  it('defaults to an empty filter and returns null when missing', async () => {
    const { repo, spies } = makeHarness();
    spies.findOneExec.mockResolvedValue(null);

    await expect(repo.findOne()).resolves.toBeNull();
    expect(spies.findOne).toHaveBeenCalledWith({});
  });
});

describe('CrudRepository.findAll', () => {
  it('defaults to page 1, 20 per page, newest first', async () => {
    const { repo, spies, doc } = makeHarness();

    const result = await repo.findAll();

    expect(spies.find).toHaveBeenCalledWith({});
    expect(spies.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(spies.skip).toHaveBeenCalledWith(0);
    expect(spies.limit).toHaveBeenCalledWith(20);
    expect(result.items).toEqual([doc]);
    expect(result.meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
  });

  it('skips (page - 1) * limit and computes totalPages from the count', async () => {
    const { repo, spies } = makeHarness();
    spies.findExec.mockResolvedValue([]);
    spies.countExec.mockResolvedValue(35);

    const result = await repo.findAll(
      { name: 'widget' },
      { page: 3, limit: 10, sort: { name: 1 } }
    );

    expect(spies.find).toHaveBeenCalledWith({ name: 'widget' });
    expect(spies.sort).toHaveBeenCalledWith({ name: 1 });
    expect(spies.skip).toHaveBeenCalledWith(20);
    expect(spies.limit).toHaveBeenCalledWith(10);
    expect(result.items).toEqual([]);
    expect(result.meta).toEqual({ page: 3, limit: 10, total: 35, totalPages: 4 });
  });

  it('reports one page when the collection is empty, not zero', async () => {
    const { repo, spies } = makeHarness();
    spies.findExec.mockResolvedValue([]);
    spies.countExec.mockResolvedValue(0);

    const result = await repo.findAll();

    expect(result.meta).toEqual({ page: 1, limit: 20, total: 0, totalPages: 1 });
  });

  it('rounds partial pages up', async () => {
    const { repo, spies } = makeHarness();
    spies.findExec.mockResolvedValue([]);
    spies.countExec.mockResolvedValue(21);

    const result = await repo.findAll({}, { limit: 20 });

    expect(result.meta).toEqual({ page: 1, limit: 20, total: 21, totalPages: 2 });
  });

  it('starts the page query and the count before either resolves', async () => {
    const { repo, spies, doc } = makeHarness();
    let resolveItems!: (items: FakeDoc[]) => void;
    let resolveTotal!: (total: number) => void;
    spies.findExec.mockImplementation(
      () =>
        new Promise<FakeDoc[]>((resolve) => {
          resolveItems = resolve;
        })
    );
    spies.countExec.mockImplementation(
      () =>
        new Promise<number>((resolve) => {
          resolveTotal = resolve;
        })
    );

    const pending = repo.findAll();

    expect(spies.find).toHaveBeenCalledTimes(1);
    expect(spies.countDocuments).toHaveBeenCalledTimes(1);

    resolveItems([doc]);
    resolveTotal(1);
    await expect(pending).resolves.toMatchObject({ items: [doc], meta: { total: 1 } });
  });
});

describe('CrudRepository.update', () => {
  it('passes new: true and runValidators: true to findByIdAndUpdate', async () => {
    const { repo, spies, doc } = makeHarness();
    const change = { name: 'renamed' };

    await expect(repo.update(ID, change)).resolves.toBe(doc);

    // Both flags are non-default in Mongoose. Without new: true the stale
    // document comes back; without runValidators: true schema validation is
    // skipped on updates.
    expect(spies.findByIdAndUpdate).toHaveBeenCalledWith(ID, change, {
      new: true,
      runValidators: true,
    });
  });

  it('throws NotFoundError naming the model when missing', async () => {
    const { repo, spies } = makeHarness();
    spies.updateExec.mockResolvedValue(null);

    const error = await rejection(repo.update(ID, { name: 'renamed' }));

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ message: 'Widget not found', statusCode: 404 });
  });
});

describe('CrudRepository.destroy', () => {
  it('returns the deleted document', async () => {
    const { repo, spies, doc } = makeHarness();

    await expect(repo.destroy(ID)).resolves.toBe(doc);
    expect(spies.findByIdAndDelete).toHaveBeenCalledWith(ID);
  });

  it('throws NotFoundError naming the model when missing', async () => {
    const { repo, spies } = makeHarness();
    spies.deleteExec.mockResolvedValue(null);

    const error = await rejection(repo.destroy(ID));

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ message: 'Widget not found', statusCode: 404 });
  });
});
