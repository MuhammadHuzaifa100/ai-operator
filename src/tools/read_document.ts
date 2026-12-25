import { config } from '@/config';
import type { ToolDef } from '@/ai/client';

export type DocForTool = { id: string; name: string; text: string | null };

export function readDocumentText(doc: DocForTool, maxChars: number = config.maxToolChars): string {
  const text = (doc.text ?? '').trim();
  const clipped =
    text.length > maxChars ? `${text.slice(0, maxChars)}\n\n[truncated: ${text.length - maxChars} more characters]` : text;
  return `FILE: ${doc.name} (id: ${doc.id})\n${clipped || '(no text could be extracted from this file)'}`;
}

export const READ_DOCUMENT_PARAMS = {
  type: 'object',
  properties: {
    documentId: {
      type: 'string',
      description: 'The id of one of the selected documents, exactly as listed in the prompt.',
    },
  },
  required: ['documentId'],
  additionalProperties: false,
} as const;

/** read_document as a native tool: the model can ask for the text of any selected file by id. */
export function makeReadDocumentTool(docs: DocForTool[]): ToolDef {
  return {
    name: 'read_document',
    description:
      'Read the full text of one of the selected documents. Use it when you need facts from a file that is not in the material yet.',
    parameters: READ_DOCUMENT_PARAMS as unknown as Record<string, unknown>,
    run: async (args) => {
      const id = typeof args.documentId === 'string' ? args.documentId : '';
      const doc = docs.find((d) => d.id === id) ?? docs.find((d) => d.name === id);
      if (!doc) {
        return `Tool error: no selected document has id "${id}". Available ids: ${docs.map((d) => `${d.id} (${d.name})`).join(', ')}.`;
      }
      return readDocumentText(doc);
    },
  };
}
