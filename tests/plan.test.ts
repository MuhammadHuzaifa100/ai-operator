import { describe, expect, test } from 'bun:test';
import { ALLOWED_TOOLS, PlanError, isAllowedTool, sanitizePlan } from '@/ai/plan';

const DOCS = ['doc-1', 'doc-2'];

describe('plan: allowed tools', () => {
  test('only the fixed tool list is allowed', () => {
    for (const t of ALLOWED_TOOLS) expect(isAllowedTool(t)).toBe(true);
    expect(isAllowedTool('search_web')).toBe(false);
    expect(isAllowedTool('delete_file')).toBe(false);
    expect(isAllowedTool('')).toBe(false);
  });
});

describe('sanitizePlan', () => {
  test('keeps a valid plan in order', () => {
    const plan = sanitizePlan(
      {
        steps: [
          { title: 'Read files', tool: 'read_document', input: { documentIds: ['doc-1', 'doc-2'], instruction: 'read' } },
          { title: 'Summarise', tool: 'summarise', input: { instruction: 'summarise the key numbers' } },
          { title: 'Write brief', tool: 'write_document', input: { instruction: 'write the brief' } },
        ],
      },
      DOCS,
    );
    expect(plan.steps.map((s) => s.tool)).toEqual(['read_document', 'summarise', 'write_document']);
    expect(plan.steps[1].input.instruction).toBe('summarise the key numbers');
    expect(plan.dropped).toEqual([]);
  });

  test('drops tools that are not on the list', () => {
    const plan = sanitizePlan(
      {
        steps: [
          { title: 'Read', tool: 'read_document', input: { documentIds: ['doc-1'] } },
          { title: 'Search', tool: 'search_web', input: { instruction: 'look it up' } },
          { title: 'Shell', tool: 'run_bash', input: {} },
          { title: 'Write', tool: 'write_document', input: {} },
        ],
      },
      DOCS,
    );
    expect(plan.steps.map((s) => s.tool)).toEqual(['read_document', 'write_document']);
    expect(plan.dropped.map((d) => d.tool)).toEqual(['search_web', 'run_bash']);
  });

  test('rejects a plan with no allowed tools', () => {
    expect(() => sanitizePlan({ steps: [{ title: 'x', tool: 'search_web' }] }, DOCS)).toThrow(PlanError);
    expect(() => sanitizePlan({ steps: [] }, DOCS)).toThrow(PlanError);
    expect(() => sanitizePlan({}, DOCS)).toThrow(PlanError);
    expect(() => sanitizePlan(null, DOCS)).toThrow(PlanError);
  });

  test('moves write_document to the end', () => {
    const plan = sanitizePlan(
      {
        steps: [
          { title: 'Read', tool: 'read_document', input: { documentIds: ['doc-1'] } },
          { title: 'Write early', tool: 'write_document', input: {} },
          { title: 'Summarise', tool: 'summarise', input: { instruction: 's' } },
        ],
      },
      DOCS,
    );
    expect(plan.steps.map((s) => s.tool)).toEqual(['read_document', 'summarise', 'write_document']);
    expect(plan.steps[plan.steps.length - 1].title).toBe('Write early');
  });

  test('adds a default write_document when the plan has none', () => {
    const plan = sanitizePlan(
      { steps: [{ title: 'Read', tool: 'read_document', input: { documentIds: ['doc-1'] } }] },
      DOCS,
    );
    expect(plan.steps[plan.steps.length - 1].tool).toBe('write_document');
  });

  test('caps the plan at 5 steps and keeps write_document last', () => {
    const plan = sanitizePlan(
      {
        steps: [
          { title: 'S1', tool: 'summarise', input: {} },
          { title: 'S2', tool: 'summarise', input: {} },
          { title: 'S3', tool: 'summarise', input: {} },
          { title: 'S4', tool: 'summarise', input: {} },
          { title: 'S5', tool: 'summarise', input: {} },
          { title: 'S6', tool: 'summarise', input: {} },
          { title: 'S7', tool: 'summarise', input: {} },
          { title: 'Write', tool: 'write_document', input: {} },
        ],
      },
      [],
    );
    expect(plan.steps.length).toBe(5);
    expect(plan.steps[plan.steps.length - 1].tool).toBe('write_document');
    expect(plan.dropped.some((d) => d.reason.includes('step cap'))).toBe(true);
  });

  test('only keeps document ids the user selected', () => {
    const plan = sanitizePlan(
      {
        steps: [
          { title: 'Read', tool: 'read_document', input: { documentIds: ['doc-1', 'made-up-id'] } },
          { title: 'Write', tool: 'write_document', input: {} },
        ],
      },
      DOCS,
    );
    expect(plan.steps[0].input.documentIds).toEqual(['doc-1']);
    expect(plan.dropped.some((d) => d.reason.includes('made-up-id'))).toBe(true);
  });

  test('adds a read_document step when files were selected but the plan never reads them', () => {
    const plan = sanitizePlan(
      {
        steps: [
          { title: 'Summarise', tool: 'summarise', input: { instruction: 'summarise' } },
          { title: 'Write', tool: 'write_document', input: { instruction: 'write' } },
        ],
      },
      DOCS,
    );
    expect(plan.steps[0].tool).toBe('read_document');
    expect(plan.steps[0].input.documentIds).toEqual(DOCS);
    expect(plan.steps[plan.steps.length - 1].tool).toBe('write_document');
  });

  test('merges several read_document steps into one', () => {
    const plan = sanitizePlan(
      {
        steps: [
          { title: 'Read 1', tool: 'read_document', input: { documentIds: ['doc-1'] } },
          { title: 'Read 2', tool: 'read_document', input: { documentIds: ['doc-2'] } },
          { title: 'Write', tool: 'write_document', input: {} },
        ],
      },
      DOCS,
    );
    const reads = plan.steps.filter((s) => s.tool === 'read_document');
    expect(reads.length).toBe(1);
    expect(reads[0].input.documentIds.sort()).toEqual(['doc-1', 'doc-2']);
  });

  test('accepts a string input as the instruction', () => {
    const plan = sanitizePlan(
      {
        steps: [
          { title: 'Read', tool: 'read_document', input: 'read the invoice' },
          { title: 'Write', tool: 'write_document', input: 'write it' },
        ],
      },
      DOCS,
    );
    expect(plan.steps[0].input.instruction).toBe('read the invoice');
    expect(plan.steps[0].input.documentIds).toEqual(DOCS);
  });
});
