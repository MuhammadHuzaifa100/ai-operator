// Extract: strict JSON output per schema, validated with Zod, one retry with the error text.
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { config } from '@/config';
import { getDb } from '@/db';
import { documents } from '@/db/schema';
import { AiError, callModel, type Msg, type RunMeta } from './client';

// nullish() = the field may be null or missing (missing becomes null). Never invent a value.
const optStr = () => z.string().nullish();
const optNum = () => z.number().nullish();

export const invoiceSchema = z.object({
  vendor: optStr(),
  invoiceNumber: optStr(),
  issueDate: optStr(),
  dueDate: optStr(),
  currency: optStr(),
  lineItems: z
    .array(
      z.object({
        description: z.string(),
        quantity: optNum(),
        unitPrice: optNum(),
        amount: optNum(),
      }),
    )
    .nullish(),
  subtotal: optNum(),
  tax: optNum(),
  total: optNum(),
});

export const resumeSchema = z.object({
  fullName: optStr(),
  email: optStr(),
  phone: optStr(),
  location: optStr(),
  headline: optStr(),
  currentCompany: optStr(),
  experienceYears: optNum(),
  skills: z.array(z.string()).nullish(),
  education: optStr(),
  certifications: z.array(z.string()).nullish(),
});

export const reportSchema = z.object({
  title: optStr(),
  organization: optStr(),
  reportDate: optStr(),
  periodCovered: optStr(),
  totalRevenue: optNum(),
  currency: optStr(),
  headlineFinding: optStr(),
  keyFindings: z.array(z.string()).nullish(),
  conclusion: optStr(),
});

export type SchemaId = 'invoice' | 'resume' | 'report';
export type ColumnType = 'text' | 'number' | 'date' | 'list';
export type ExtractColumn = { key: string; label: string; type: ColumnType };

export type ExtractSchemaDef = {
  id: SchemaId;
  label: string;
  description: string;
  zod: z.ZodTypeAny;
  columns: ExtractColumn[];
};

export const EXTRACT_SCHEMAS: Record<SchemaId, ExtractSchemaDef> = {
  invoice: {
    id: 'invoice',
    label: 'Invoice',
    description: 'Vendor, invoice number, dates, line items, subtotal, tax and total.',
    zod: invoiceSchema,
    columns: [
      { key: 'vendor', label: 'Vendor', type: 'text' },
      { key: 'invoiceNumber', label: 'Invoice number', type: 'text' },
      { key: 'issueDate', label: 'Issue date', type: 'date' },
      { key: 'dueDate', label: 'Due date', type: 'date' },
      { key: 'currency', label: 'Currency', type: 'text' },
      { key: 'lineItems', label: 'Line items', type: 'list' },
      { key: 'subtotal', label: 'Subtotal', type: 'number' },
      { key: 'tax', label: 'Tax', type: 'number' },
      { key: 'total', label: 'Total', type: 'number' },
    ],
  },
  resume: {
    id: 'resume',
    label: 'Resume',
    description: 'Contact details, current role, experience, skills and education.',
    zod: resumeSchema,
    columns: [
      { key: 'fullName', label: 'Full name', type: 'text' },
      { key: 'email', label: 'Email', type: 'text' },
      { key: 'phone', label: 'Phone', type: 'text' },
      { key: 'location', label: 'Location', type: 'text' },
      { key: 'headline', label: 'Headline', type: 'text' },
      { key: 'currentCompany', label: 'Current company', type: 'text' },
      { key: 'experienceYears', label: 'Years of experience', type: 'number' },
      { key: 'skills', label: 'Skills', type: 'list' },
      { key: 'education', label: 'Education', type: 'text' },
      { key: 'certifications', label: 'Certifications', type: 'list' },
    ],
  },
  report: {
    id: 'report',
    label: 'Report',
    description: 'Title, organisation, date, period, revenue, findings and conclusion.',
    zod: reportSchema,
    columns: [
      { key: 'title', label: 'Title', type: 'text' },
      { key: 'organization', label: 'Organization', type: 'text' },
      { key: 'reportDate', label: 'Report date', type: 'date' },
      { key: 'periodCovered', label: 'Period covered', type: 'text' },
      { key: 'totalRevenue', label: 'Total revenue', type: 'number' },
      { key: 'currency', label: 'Currency', type: 'text' },
      { key: 'headlineFinding', label: 'Headline finding', type: 'text' },
      { key: 'keyFindings', label: 'Key findings', type: 'list' },
      { key: 'conclusion', label: 'Conclusion', type: 'text' },
    ],
  },
};

export const SCHEMA_IDS: SchemaId[] = ['invoice', 'resume', 'report'];

export function isSchemaId(v: unknown): v is SchemaId {
  return typeof v === 'string' && (SCHEMA_IDS as string[]).includes(v);
}

export type ExtractRow = { key: string; label: string; type: ColumnType; value: unknown };

export function normalizeExtraction(id: SchemaId, parsed: unknown): Record<string, unknown> {
  const def = EXTRACT_SCHEMAS[id];
  const obj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const col of def.columns) {
    const v = obj[col.key];
    if (v === undefined || v === null) out[col.key] = col.type === 'list' ? [] : null;
    else out[col.key] = v;
  }
  return out;
}

export function buildRows(id: SchemaId, data: Record<string, unknown>): ExtractRow[] {
  return EXTRACT_SCHEMAS[id].columns.map((c) => ({
    key: c.key,
    label: c.label,
    type: c.type,
    value: data[c.key] ?? (c.type === 'list' ? [] : null),
  }));
}

export async function getOwnedDocument(userId: string, documentId: string) {
  const rows = await getDb()
    .select()
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export type ExtractionResult = {
  schema: ExtractSchemaDef;
  data: Record<string, unknown>;
  rows: ExtractRow[];
  run: RunMeta;
  raw: string;
};

export async function runExtraction(opts: {
  userId: string;
  documentId: string;
  schemaId: SchemaId;
  jobId?: string | null;
  stepId?: string | null;
}): Promise<ExtractionResult> {
  const def = EXTRACT_SCHEMAS[opts.schemaId];
  const doc = await getOwnedDocument(opts.userId, opts.documentId);
  if (!doc) throw new AiError('NOT_FOUND', 'The file was not found. Upload it again.');

  const header = `Document name: ${doc.name}\nExtract the ${def.label.toLowerCase()} fields from this document.`;
  let content: Msg['content'];

  if (doc.kind === 'image') {
    if (!doc.rawBase64) throw new AiError('UNREADABLE', 'Could not read this file: the image data is missing.');
    content = [
      { type: 'text', text: `${header}\nThe document is attached as an image.` },
      { type: 'image_url', image_url: { url: `data:${doc.mime};base64,${doc.rawBase64}`, detail: 'auto' } },
    ];
  } else {
    const text = (doc.text ?? '').trim();
    if (!text) {
      throw new AiError('UNREADABLE', 'Could not read this file: no text was found in it (scanned PDFs are not supported).');
    }
    const clipped = text.length > config.maxExtractChars ? text.slice(0, config.maxExtractChars) : text;
    content = `${header}\n\nDocument text:\n${clipped}`;
  }

  const res = await callModel({
    promptVersion: config.prompts.extract,
    messages: [{ role: 'user', content }],
    schema: def.zod as z.ZodType<unknown, z.ZodTypeDef, unknown>,
    schemaName: def.id,
    jobId: opts.jobId ?? null,
    stepId: opts.stepId ?? null,
    userId: opts.userId ?? null,
    maxTokens: 1600,
  });

  const data = normalizeExtraction(def.id, res.parsed);
  return { schema: def, data, rows: buildRows(def.id, data), run: res.run, raw: res.text };
}
