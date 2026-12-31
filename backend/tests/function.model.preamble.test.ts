import { describe, it, expect } from 'vitest';
import mongoose from 'mongoose';

import FunctionModel from '../src/Models/function.model.js';

/**
 * Regression — `preamble` was dropped on save. The extractor computes it, but
 * the strict function schema had no `preamble` path, so `insertMany` in
 * `replaceForRepo` silently removed it and every probe read from Mongo saw
 * `undefined`. A pure function reading a same-file constant then threw
 * ReferenceError in the sandbox.
 *
 * Validated offline: the schema is checked without a database connection.
 */
describe('FunctionModel preamble persistence', () => {
  it('keeps the preamble the extractor computed', () => {
    const doc = new FunctionModel({
      repoId: new mongoose.Types.ObjectId(),
      name: 'clamp',
      file: 'src/clamp.ts',
      startLine: 1,
      endLine: 3,
      body: 'function clamp(x) { return Math.min(x, LIMIT); }',
      bodyHash: 'hash-clamp',
      loc: 3,
      isPure: true,
      language: 'ts',
      preamble: 'const LIMIT = 3;',
    });

    expect(doc.preamble).toBe('const LIMIT = 3;');
  });

  it('keeps the preamble through the document build that insertMany performs', () => {
    // replaceForRepo hands plain objects to insertMany, which builds each
    // document through the model constructor and persists its toObject() form.
    // The strict schema must keep the path or the value vanishes here.
    expect(FunctionModel.schema.path('preamble')).toBeDefined();

    const persisted = new FunctionModel({
      repoId: new mongoose.Types.ObjectId(),
      name: 'clamp',
      file: 'src/clamp.ts',
      startLine: 1,
      endLine: 3,
      body: 'function clamp(x) { return Math.min(x, LIMIT); }',
      bodyHash: 'hash-clamp',
      loc: 3,
      isPure: true,
      language: 'ts',
      preamble: 'const LIMIT = 3;',
    }).toObject();

    expect(persisted.preamble).toBe('const LIMIT = 3;');
  });
});
