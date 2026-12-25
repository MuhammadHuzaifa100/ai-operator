import { describe, expect, test } from 'bun:test';
import { computeCost, estimateTokens, formatUsd, priceFor } from '@/ai/cost';

describe('cost maths', () => {
  test('computes input + output cost from the price table', () => {
    // gpt-4.1-mini: $0.40 / 1M in, $1.60 / 1M out
    expect(computeCost('gpt-4.1-mini', 1000, 500)).toBeCloseTo(0.0012, 6);
    expect(computeCost('gpt-4.1-mini', 1_000_000, 1_000_000)).toBeCloseTo(2.0, 6);
  });

  test('matches dated model snapshots by prefix', () => {
    expect(priceFor('gpt-4.1-mini-2025-04-14')).not.toBeNull();
    expect(computeCost('gpt-4.1-mini-2025-04-14', 1000, 0)).toBeCloseTo(0.0004, 6);
  });

  test('embedding models have no output price', () => {
    expect(computeCost('text-embedding-3-small', 1_000_000, 0)).toBeCloseTo(0.02, 6);
    expect(computeCost('text-embedding-3-small', 0, 999_999)).toBe(0);
  });

  test('unknown / local models cost zero', () => {
    expect(priceFor('llama3.2')).toBeNull();
    expect(computeCost('llama3.2', 5000, 5000)).toBe(0);
  });

  test('negative token counts never reduce the cost', () => {
    expect(computeCost('gpt-4.1-mini', -100, -100)).toBe(0);
  });

  test('estimateTokens is about 4 characters per token', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('a'.repeat(400))).toBe(100);
  });

  test('formatUsd keeps small costs readable', () => {
    expect(formatUsd(0)).toBe('$0.0000');
    expect(formatUsd(0.0042)).toBe('$0.0042');
    expect(formatUsd(0.000012)).toBe('$0.000012');
    expect(formatUsd(1.234)).toBe('$1.23');
  });
});
