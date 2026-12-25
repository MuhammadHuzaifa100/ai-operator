// Plain types shared between server components (props) and client components.

export type DocLite = {
  id: string;
  name: string;
  kind: string;
  status: string;
  size: number;
  error: string | null;
  chunkCount: number;
  createdAt: string;
  isSample?: boolean;
};

export type CitationLite = {
  n: number;
  chunkId: string;
  documentId: string;
  documentName: string;
  page: number | null;
  section: string | null;
  content: string;
  similarity: number;
};

export type AskResultLite = {
  citations?: CitationLite[];
  refused?: boolean;
  runId?: string | null;
  runCostUsd?: number;
  bestSimilarity?: number | null;
  model?: string;
  promptVersion?: string;
};

export type AskHistoryItem = {
  id: string;
  question: string;
  status: string;
  answer: string | null;
  result: AskResultLite | null;
  error: string | null;
  createdAt: string;
};

export type RunEventAsk =
  | { type: 'job'; jobId: string }
  | { type: 'step'; index: number; status: string; title: string; tool: string }
  | { type: 'delta'; text: string }
  | {
      type: 'done';
      jobId: string;
      answer: string;
      citations: CitationLite[];
      refused: boolean;
      runId: string | null;
      costUsd: number;
      runCostUsd: number;
      latencyMs: number;
      model: string;
      promptVersion: string;
      retrievalMs: number;
      bestSimilarity: number | null;
    }
  | { type: 'error'; message: string; code?: string; jobId?: string };
