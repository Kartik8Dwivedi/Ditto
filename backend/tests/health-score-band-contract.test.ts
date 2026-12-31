import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { healthBadgeColor } from '../src/Services/intelligence.service.js';

/**
 * The health-score bands are defined in both packages: `healthBadgeColor` here
 * picks the shields.io colour, while the frontend's `scoreBand` picks the
 * label. Nothing imports across the package boundary, so they can drift and
 * the README badge can contradict the page it links to.
 *
 * `contracts/health-score-bands.json` is the shared statement of what the
 * bands are. Both packages' tests check every score from 0 to 100 against it,
 * so changing a boundary in one place fails a suite. See issue #235.
 */
interface HealthScoreBand {
  minScore: number;
  healthBadgeColor: 'green' | 'yellow' | 'red';
  label: string;
}

const contract = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../contracts/health-score-bands.json', import.meta.url)),
    'utf8'
  )
) as { bands: HealthScoreBand[] };

function expectedBand(score: number): HealthScoreBand {
  const band = [...contract.bands]
    .sort((a, b) => b.minScore - a.minScore)
    .find((candidate) => score >= candidate.minScore);
  if (!band) throw new Error(`Health-score contract has no band for score ${score}`);
  return band;
}

describe('health-score band contract (backend)', () => {
  it('healthBadgeColor agrees with the shared contract for every score 0-100', () => {
    const disagreements = Array.from({ length: 101 }, (_, score) => ({
      score,
      contract: expectedBand(score).healthBadgeColor,
      actual: healthBadgeColor(score),
    })).filter(({ contract: expected, actual }) => expected !== actual);

    expect(disagreements).toEqual([]);
  });
});
