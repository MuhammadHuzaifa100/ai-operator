// Test-only alias so the schema tests stay readable.
export type AiZod = Parameters<typeof import('@/ai/client').validateReply>[1];
export { validateReply } from '@/ai/client';
