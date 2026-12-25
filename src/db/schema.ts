import {
  pgTable,
  uuid,
  text,
  integer,
  real,
  timestamp,
  jsonb,
  doublePrecision,
  smallint,
  boolean,
  index,
  uniqueIndex,
  vector,
} from 'drizzle-orm/pg-core';
import { EMBEDDING_DIMS } from '../config';

// users — id, email (+ password hash for the single-role sign-in)
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// documents — uploaded files. text = extracted plain text, rawBase64 = original bytes (for vision extraction).
export const documents = pgTable(
  'documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    status: text('status').notNull().default('processing'), // processing | ready | failed
    kind: text('kind').notNull().default('text'), // pdf | text | markdown | image
    text: text('text'),
    rawBase64: text('raw_base64'),
    isSample: boolean('is_sample').notNull().default(false),
    isEval: boolean('is_eval').notNull().default(false),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('documents_user_idx').on(t.userId, t.createdAt)],
);

// chunks — ~800 token pieces of a document with their embedding
export const chunks = pgTable(
  'chunks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    index: integer('index').notNull(),
    page: integer('page'),
    section: text('section'),
    content: text('content').notNull(),
    tokens: integer('tokens').notNull().default(0),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIMS }),
  },
  (t) => [index('chunks_document_idx').on(t.documentId)],
);

// jobs — one unit of work: ask | extract | workflow
export const jobs = pgTable(
  'jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // ask | extract | workflow
    status: text('status').notNull().default('running'), // running | done | failed
    goal: text('goal').notNull().default(''),
    title: text('title').notNull().default(''),
    output: text('output'),
    result: jsonb('result').$type<unknown>(),
    error: text('error'),
    isEval: boolean('is_eval').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [index('jobs_user_idx').on(t.userId, t.createdAt)],
);

// steps — one row per step of a job
export const steps = pgTable(
  'steps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    index: integer('index').notNull(),
    title: text('title').notNull().default(''),
    tool: text('tool').notNull().default(''),
    status: text('status').notNull().default('idle'), // idle | running | done | failed
    input: jsonb('input').$type<unknown>(),
    output: text('output'),
    error: text('error'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [index('steps_job_idx').on(t.jobId, t.index)],
);

// runs — every model call (and every refusal) with tokens, cost and latency
export const runs = pgTable(
  'runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    stepId: uuid('step_id').references(() => steps.id, { onDelete: 'set null' }),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    costUsd: doublePrecision('cost_usd').notNull().default(0),
    latencyMs: integer('latency_ms').notNull().default(0),
    status: text('status').notNull().default('ok'), // ok | error | refused
    error: text('error'),
    rawOutput: text('raw_output'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('runs_user_idx').on(t.userId, t.createdAt), index('runs_job_idx').on(t.jobId, t.createdAt), index('runs_created_idx').on(t.createdAt)],
);

// feedback — thumbs up / down per run (one per user)
export const feedback = pgTable(
  'feedback',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rating: smallint('rating').notNull(), // 1 = up, -1 = down
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('feedback_run_user_idx').on(t.runId, t.userId)],
);

// evals — one row per run of the fixed 20-sample test set
export const evals = pgTable('evals', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  total: integer('total').notNull(),
  passed: integer('passed').notNull(),
  avgLatencyMs: real('avg_latency_ms').notNull(),
  avgCostUsd: doublePrecision('avg_cost_usd').notNull(),
  failures: jsonb('failures').$type<EvalFailure[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type EvalFailure = {
  name: string;
  kind: 'ask' | 'extract';
  reason: string;
  expected?: string;
  got?: string;
  promptVersion?: string;
};

export type User = typeof users.$inferSelect;
export type Document = typeof documents.$inferSelect;
export type Chunk = typeof chunks.$inferSelect;
export type Job = typeof jobs.$inferSelect;
export type Step = typeof steps.$inferSelect;
export type Run = typeof runs.$inferSelect;
export type EvalRow = typeof evals.$inferSelect;
