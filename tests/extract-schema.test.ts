import { describe, expect, test } from 'bun:test';
import { AiZod, validateReply } from './helpers/schema';
import {
  EXTRACT_SCHEMAS,
  buildRows,
  invoiceSchema,
  isSchemaId,
  normalizeExtraction,
  reportSchema,
  resumeSchema,
} from '@/ai/extract';

const validInvoice = {
  vendor: 'Brightline Office Supplies',
  invoiceNumber: 'INV-2048',
  issueDate: '2025-09-14',
  dueDate: '2025-10-14',
  currency: 'USD',
  lineItems: [{ description: 'Standing desk', quantity: 4, unitPrice: 420, amount: 1680 }],
  subtotal: 4280,
  tax: 342.4,
  total: 4622.4,
};

describe('extraction schemas', () => {
  test('invoice schema accepts a correct object', () => {
    expect(invoiceSchema.safeParse(validInvoice).success).toBe(true);
  });

  test('invoice schema rejects a total that is a string (e.g. "$4,622.40")', () => {
    const res = invoiceSchema.safeParse({ ...validInvoice, total: '$4,622.40' });
    expect(res.success).toBe(false);
    if (!res.success) expect(res.error.issues[0].path).toEqual(['total']);
  });

  test('invoice schema rejects a line item with a non-numeric quantity', () => {
    const res = invoiceSchema.safeParse({
      ...validInvoice,
      lineItems: [{ description: 'Chair', quantity: 'twelve', unitPrice: 185, amount: 2220 }],
    });
    expect(res.success).toBe(false);
  });

  test('missing or null fields are allowed (never invent a value)', () => {
    expect(invoiceSchema.safeParse({}).success).toBe(true);
    expect(invoiceSchema.safeParse({ vendor: 'X', total: null, lineItems: null }).success).toBe(true);
  });

  test('resume schema checks array fields', () => {
    expect(
      resumeSchema.safeParse({
        fullName: 'Ayesha Khan',
        skills: ['SQL', 'Python'],
        experienceYears: 7,
      }).success,
    ).toBe(true);
    expect(resumeSchema.safeParse({ skills: 'SQL, Python' }).success).toBe(false);
  });

  test('report schema checks numeric revenue', () => {
    expect(reportSchema.safeParse({ title: 'Sales', totalRevenue: 8450000, currency: 'USD' }).success).toBe(true);
    expect(reportSchema.safeParse({ title: 'Sales', totalRevenue: '8,450,000' }).success).toBe(false);
  });

  test('schema ids are checked', () => {
    expect(isSchemaId('invoice')).toBe(true);
    expect(isSchemaId('resume')).toBe(true);
    expect(isSchemaId('report')).toBe(true);
    expect(isSchemaId('passport')).toBe(false);
  });
});

describe('normalizeExtraction and buildRows', () => {
  test('missing fields become null and missing lists become []', () => {
    const data = normalizeExtraction('invoice', { vendor: 'X', total: 10 });
    expect(data.vendor).toBe('X');
    expect(data.total).toBe(10);
    expect(data.invoiceNumber).toBeNull();
    expect(data.lineItems).toEqual([]);
    expect(Object.keys(data).sort()).toEqual(EXTRACT_SCHEMAS.invoice.columns.map((c) => c.key).sort());
  });

  test('rows follow the column list with labels and types', () => {
    const rows = buildRows('resume', normalizeExtraction('resume', { fullName: 'Mei Lin Chen', skills: ['Figma'] }));
    expect(rows[0]).toMatchObject({ key: 'fullName', label: 'Full name', type: 'text', value: 'Mei Lin Chen' });
    const skills = rows.find((r) => r.key === 'skills');
    expect(skills).toMatchObject({ type: 'list', value: ['Figma'] });
    const certs = rows.find((r) => r.key === 'certifications');
    expect(certs?.value).toEqual([]);
  });
});

describe('reply validation', () => {
  test('parses JSON wrapped in markdown fences', () => {
    const res = validateReply('```json\n{"vendor":"X","total":12.5}\n```', invoiceSchema as unknown as AiZod, 'invoice');
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value).toMatchObject({ vendor: 'X', total: 12.5 });
  });

  test('extracts the JSON object from prose around it', () => {
    const res = validateReply('Here you go: {"vendor":"Y"} — done.', invoiceSchema as unknown as AiZod, 'invoice');
    expect(res.ok).toBe(true);
  });

  test('reports a non-JSON reply', () => {
    const res = validateReply('I cannot read this file.', invoiceSchema as unknown as AiZod, 'invoice');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('JSON');
  });

  test('reports a schema mismatch with the field path', () => {
    const res = validateReply('{"total":"$4,622.40"}', invoiceSchema as unknown as AiZod, 'invoice');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('Schema validation failed');
      expect(res.error).toContain('total');
    }
  });
});
