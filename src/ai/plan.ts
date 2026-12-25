// Planning: one model call returns a small JSON plan. Every step is checked against the allowed tool list
// before anything runs. Unknown tools are dropped, the step cap is enforced, and the last step is write_document.
import { z } from 'zod';
import { config } from '@/config';
import { callModel, type RunMeta } from './client';
import { checkStepCount } from './guard';

export const ALLOWED_TOOLS = ['read_document', 'summarise', 'write_document'] as const;
export type ToolName = (typeof ALLOWED_TOOLS)[number];

export type PlanStep = {
  title: string;
  tool: ToolName;
  input: { instruction: string; documentIds: string[] };
};

export type Plan = {
  steps: PlanStep[];
  dropped: { title: string; tool: string; reason: string }[];
};

export class PlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlanError';
  }
}

const RawStep = z.object({
  title: z.string().nullish(),
  tool: z.string().nullish(),
  input: z.union([z.string(), z.record(z.unknown())]).nullish(),
});

export const RawPlanSchema = z.object({
  steps: z.array(RawStep).nullish(),
});

export function isAllowedTool(tool: string): tool is ToolName {
  return (ALLOWED_TOOLS as readonly string[]).includes(tool);
}

/** Validate a raw plan object. Pure function — no model call, no database. */
export function sanitizePlan(raw: unknown, validDocIds: string[]): Plan {
  const parsed = RawPlanSchema.safeParse(raw);
  if (!parsed.success) {
    throw new PlanError('The planner did not return a valid plan. It needs a "steps" array.');
  }
  const rawSteps = parsed.data.steps ?? [];
  const dropped: Plan['dropped'] = [];
  let steps: PlanStep[] = [];

  for (let i = 0; i < rawSteps.length; i++) {
    const s = rawSteps[i];
    const title = (s.title ?? '').trim() || `Step ${i + 1}`;
    const tool = (s.tool ?? '').trim();
    if (!isAllowedTool(tool)) {
      dropped.push({ title, tool: tool || '(none)', reason: 'tool not allowed' });
      continue;
    }
    let instruction = '';
    let documentIds: string[] = [];
    if (typeof s.input === 'string') {
      instruction = s.input.trim();
    } else if (s.input && typeof s.input === 'object') {
      const obj = s.input as Record<string, unknown>;
      instruction =
        typeof obj.instruction === 'string'
          ? obj.instruction.trim()
          : typeof obj.query === 'string'
            ? obj.query.trim()
            : typeof obj.focus === 'string'
              ? obj.focus.trim()
              : '';
      const ids = Array.isArray(obj.documentIds)
        ? obj.documentIds
        : Array.isArray(obj.documentId)
          ? obj.documentId
          : typeof obj.documentId === 'string'
            ? [obj.documentId]
            : [];
      // Only ids the user actually selected are kept.
      documentIds = ids.filter((x): x is string => typeof x === 'string' && validDocIds.includes(x));
      for (const id of ids) {
        if (typeof id === 'string' && !validDocIds.includes(id)) {
          dropped.push({ title, tool: 'documentId', reason: `unknown document id ${id}` });
        }
      }
    }
    steps.push({ title, tool, input: { instruction, documentIds } });
  }

  if (steps.length === 0) {
    throw new PlanError('The planner did not return any allowed tool calls.');
  }

  // 1. A read_document step is needed when files were selected: make sure one exists and reads every selected file.
  const readIndex = steps.findIndex((s) => s.tool === 'read_document');
  if (validDocIds.length > 0) {
    if (readIndex === -1) {
      steps.unshift({
        title: 'Read the selected files',
        tool: 'read_document',
        input: { instruction: 'Read the selected files.', documentIds: [...validDocIds] },
      });
    } else {
      for (const s of steps) {
        if (s.tool === 'read_document' && s.input.documentIds.length === 0) s.input.documentIds = [...validDocIds];
      }
      // All read_document steps with no ids read everything; merge more than one read step into the first.
      const reads = steps.filter((s) => s.tool === 'read_document');
      if (reads.length > 1) {
        const merged = new Set<string>();
        for (const r of reads) for (const id of r.input.documentIds) merged.add(id);
        reads[0].input.documentIds = [...merged];
        steps = steps.filter((s) => s.tool !== 'read_document' || s === reads[0]);
      }
    }
  }

  // 2. Keep only the last write_document step and move it to the end. Add one if the plan has none.
  const writeSteps = steps.filter((s) => s.tool === 'write_document');
  const body = steps.filter((s) => s.tool !== 'write_document');
  const lastWrite: PlanStep =
    writeSteps[writeSteps.length - 1] ??
    {
      title: 'Write the final document',
      tool: 'write_document',
      input: { instruction: 'Write the final document for the goal as markdown.', documentIds: [] },
    };
  for (const w of writeSteps.slice(0, -1)) {
    dropped.push({ title: w.title, tool: w.tool, reason: 'only the last write_document step is kept' });
  }
  const ordered: PlanStep[] = [...body, lastWrite];

  // 3. Step cap (max 5): keep the earliest steps and always keep write_document last.
  let finalSteps = ordered;
  if (ordered.length > config.maxSteps) {
    finalSteps = [...ordered.slice(0, config.maxSteps - 1), ordered[ordered.length - 1]];
    for (const s of ordered.slice(config.maxSteps - 1, ordered.length - 1)) {
      dropped.push({ title: s.title, tool: s.tool, reason: `over the ${config.maxSteps} step cap` });
    }
  }
  checkStepCount(finalSteps.length); // guard: throws if the cap is ever exceeded

  return { steps: finalSteps, dropped };
}

/** Ask the model for a plan, then validate it against the allowed tools. */
export async function createPlan(opts: {
  goal: string;
  docs: { id: string; name: string; preview: string }[];
  jobId: string;
  stepId: string | null;
  userId?: string | null;
}): Promise<{ plan: Plan; run: RunMeta }> {
  const docLines = opts.docs
    .map((d, i) => `- id: ${d.id} | name: ${d.name} | preview: ${d.preview.replace(/\s+/g, ' ').slice(0, 240) || '(no text)'} | ${i + 1} of ${opts.docs.length}`)
    .join('\n');
  const userMessage = `Goal: ${opts.goal}\n\nAvailable documents (use these ids only):\n${docLines || '(none)'}`;

  const res = await callModel({
    promptVersion: config.prompts.plan,
    messages: [{ role: 'user', content: userMessage }],
    schema: RawPlanSchema as unknown as z.ZodType<unknown, z.ZodTypeDef, unknown>,
    schemaName: 'plan',
    jobId: opts.jobId,
    stepId: opts.stepId,
    userId: opts.userId ?? null,
    maxTokens: 900,
  });

  const plan = sanitizePlan(res.parsed, opts.docs.map((d) => d.id));
  return { plan, run: res.run };
}
