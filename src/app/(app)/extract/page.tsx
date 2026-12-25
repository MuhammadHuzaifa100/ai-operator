import { and, desc, eq, sql } from 'drizzle-orm';
import { EXTRACT_SCHEMAS, SCHEMA_IDS } from '@/ai/extract';
import { ExtractView } from '@/components/extract/ExtractView';
import { ErrorPanel } from '@/components/ErrorPanel';
import { getDb } from '@/db';
import { chunks, documents } from '@/db/schema';
import { errorMessage } from '@/lib/api';
import { getPageActor } from '@/lib/guest';
import type { DocLite } from '@/lib/ui-types';

export const dynamic = 'force-dynamic';

export default async function ExtractPage() {
  const schemas = SCHEMA_IDS.map((id) => ({
    id,
    label: EXTRACT_SCHEMAS[id].label,
    description: EXTRACT_SCHEMAS[id].description,
  }));
  const actor = await getPageActor().catch(() => null);
  if (!actor) return <ExtractView initialDocuments={[]} schemas={schemas} />;
  const user = actor.user;

  try {
    const rows = await getDb()
      .select({
        id: documents.id,
        name: documents.name,
        kind: documents.kind,
        status: documents.status,
        size: documents.size,
        error: documents.error,
        createdAt: documents.createdAt,
        chunkCount: sql<string>`(select count(*) from ${chunks} where ${chunks.documentId} = ${documents.id})`,
      })
      .from(documents)
      .where(and(eq(documents.userId, user.id), eq(documents.isEval, false)))
      .orderBy(desc(documents.createdAt))
      .limit(100);

    const docs: DocLite[] = rows.map((d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind,
      status: d.status,
      size: d.size,
      error: d.error,
      chunkCount: Number(d.chunkCount),
      createdAt: d.createdAt.toISOString(),
    }));

    return <ExtractView initialDocuments={docs} schemas={schemas} />;
  } catch (e) {
    return <ErrorPanel title="Could not load Extract" message={errorMessage(e)} />;
  }
}
