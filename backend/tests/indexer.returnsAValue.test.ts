import { describe, it, expect } from 'vitest';
import { Node, Project, ScriptTarget } from 'ts-morph';

import { returnsAValue } from '../src/Services/indexer/purity.js';

/**
 * `returnsAValue(fn)` decides whether a function produces a value the prober can
 * compare. It is a hard gate in the purity check (`purity.ts`:
 * `if (!returnsAValue(fn)) fail('returns nothing to compare')`): a false negative
 * silently drops a function from clone comparison, and a false positive lets a
 * value-less function through.
 *
 * The fixtures are parsed with ts-morph using the same in-memory project options
 * as `extractFromSource`, then handed to `returnsAValue` directly.
 */

const parse = (source: string) => {
  const project = new Project({
    useInMemoryFileSystem: true,
    skipAddingFilesFromTsConfig: true,
    skipFileDependencyResolution: true,
    compilerOptions: {
      target: ScriptTarget.Latest,
      allowJs: true,
      noLib: true,
      noResolve: true,
    },
  });
  return project.createSourceFile('src/returnsAValue.fixture.ts', source, { overwrite: true });
};

const targetFunction = (source: string): Node => {
  const sourceFile = parse(source);
  const declaration = sourceFile.getFunction('target');
  if (declaration) return declaration;
  const initialiser = sourceFile.getVariableDeclaration('target')?.getInitializer();
  if (initialiser) return initialiser;
  throw new Error('fixture must declare a function or arrow named target');
};

describe('returnsAValue', () => {
  it('returns true for a function with a return expression', () => {
    const fn = targetFunction(`
      function target(values: number[]): number {
        const doubled = values.map((value) => value * 2);
        return doubled.reduce((sum, value) => sum + value, 0);
      }
    `);
    expect(returnsAValue(fn)).toBe(true);
  });

  it('returns false for a bare return statement', () => {
    const fn = targetFunction(`
      function target(values: number[]): void {
        if (values.length === 0) {
          return;
        }
        console.log(values.join(', '));
      }
    `);
    expect(returnsAValue(fn)).toBe(false);
  });

  it('returns false when the function has no return at all', () => {
    const fn = targetFunction(`
      function target(values: number[]): void {
        const joined = values.join(', ');
        console.log(joined);
      }
    `);
    expect(returnsAValue(fn)).toBe(false);
  });

  it('ignores a return that belongs to a nested function', () => {
    const fn = targetFunction(`
      function target(values: number[]): void {
        function double(value: number): number {
          const result = value * 2;
          return result;
        }
        console.log(values.map(double));
      }
    `);
    expect(returnsAValue(fn)).toBe(false);
  });

  it('returns true for an arrow with an implicit return', () => {
    const fn = targetFunction(`
      const target = (value: number) => value * 2;
    `);
    expect(returnsAValue(fn)).toBe(true);
  });
});
