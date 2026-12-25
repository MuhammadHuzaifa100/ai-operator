import { config } from '@/config';
import { callModel, type RunMeta, type ToolDef } from '@/ai/client';

/** summarise: one model call over the material collected so far. Can call read_document as a native tool. */
export async function summariseStep(opts: {
  jobId: string;
  stepId: string;
  userId?: string | null;
  instruction: string;
  material: string;
  stream?: (text: string) => void;
  tools?: ToolDef[];
  onToolCall?: (info: { name: string; args: unknown; result: string }) => void;
}): Promise<{ text: string; run: RunMeta }> {
  const material = opts.material.trim() ? opts.material.slice(0, config.maxMaterialChars) : '(no material yet)';
  const res = await callModel({
    promptVersion: config.prompts.summarise,
    messages: [
      {
        role: 'user',
        content: `Instruction: ${opts.instruction || 'Summarise the material.'}\n\nMaterial:\n${material}`,
      },
    ],
    stream: opts.stream,
    tools: opts.tools,
    onToolCall: opts.onToolCall,
    jobId: opts.jobId,
    stepId: opts.stepId,
    userId: opts.userId ?? null,
  });
  return { text: res.text.trim(), run: res.run };
}
