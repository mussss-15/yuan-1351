import { describe, it, expect } from 'vitest';
import { runDataValidation } from '../../scripts/validate-data';

describe('Data Integrity & Source Table Validation', () => {
  it('passes all schema, graph, probability, label, audio, audit, source-table, and star.lock checks', () => {
    const res = runDataValidation(false);
    expect(res.errors).toEqual([]);
    expect(res.passed.length).toBeGreaterThanOrEqual(10);
  });
});
