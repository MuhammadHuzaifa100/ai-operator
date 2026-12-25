import { config } from '@/config';
import { callModel, type RunMeta } from '@/ai/client';
import { stripFences } from '@/lib/format';

/** write_document: the last step of every workflow. Produces the final markdown document. */
export async function writeDocumentStep(opts: {
  jobId: string;
  stepId: string;
  userId?: string | null;
  goal: string;
  instruction: string;
  material: string;
  stream?: (text: string) => void;
}): Promise<{ text: string; run: RunMeta }> {
  const material = opts.material.trim() ? opts.material.slice(0, config.maxMaterialChars) : '(no material)';
  const res = await callModel({
    promptVersion: config.prompts.write,
    messages: [
      {
        role: 'user',
        content: `Goal: ${opts.goal}\n\nInstruction for this step: ${
          opts.instruction || 'Write the final document for the goal.'
        }\n\nMaterial from earlier steps:\n${material}`,
      },
    ],
    stream: opts.stream,
    jobId: opts.jobId,
    stepId: opts.stepId,
    userId: opts.userId ?? null,
    maxTokens: 2000,
  });
  return { text: stripFences(res.text).trim(), run: res.run };
}
