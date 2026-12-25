import { and, desc, eq, sql } from 'drizzle-orm';
import { checkUpload } from '@/ai/guard';
import { getDb } from '@/db';
import { chunks, documents } from '@/db/schema';
import { currentActor, ensureActor, errorMessage, fail, loginRequired, ok, trialBlocked } from '@/lib/api';
import { ingestDocument } from '@/ingest/pipeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** List the user's uploaded files (eval-only sample files are hidden). Guests see their own files. */
export async function GET() {
  const actor = await currentActor();
  if (!actor) return fail('Not signed in.', 401);
  const user = actor.user;
  try {
    const rows = await getDb()
      .select({
        id: documents.id,
        name: documents.name,
        mime: documents.mime,
        kind: documents.kind,
        size: documents.size,
        status: documents.status,
        error: documents.error,
        isSample: documents.isSample,
        createdAt: documents.createdAt,
        chunkCount: sql<string>`(select count(*) from ${chunks} where ${chunks.documentId} = ${documents.id})`,
      })
      .from(documents)
      .where(and(eq(documents.userId, user.id), eq(documents.isEval, false)))
      .orderBy(desc(documents.createdAt))
      .limit(200);
    return ok({
      documents: rows.map((r) => ({
        ...r,
        chunkCount: Number(r.chunkCount),
        hasText: r.kind !== 'image',
      })),
    });
  } catch (e) {
    return fail(errorMessage(e), 500);
  }
}

/** Upload one file: guard → parse → chunk → embed → store. */
export async function POST(req: Request) {
  const actor = await ensureActor();
  if (!actor) return fail('Not signed in.', 401);
  if (await trialBlocked(actor)) return loginRequired();
  const user = actor.user;

  let form: FormData | null = null;
  try {
    form = await req.formData();
  } catch {
    return fail('Send the file as multipart/form-data.', 400);
  }
  const file = form.get('file');
  if (!file || typeof file === 'string') return fail('No file was sent. Choose a file and try again.', 400);

  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const chk = checkUpload({ name: file.name, type: file.type, size: bytes.length });
    if (!chk.ok) return fail(chk.message, 400, chk.code);

    const res = await ingestDocument({ userId: user.id, name: file.name, mime: chk.mime, kind: chk.kind, bytes });
    if (res.status !== 'ready') {
      return Response.json(
        { ok: false, documentId: res.documentId, error: res.error ?? 'Could not read this file.', code: 'INGEST_FAILED' },
        { status: 422 },
      );
    }
    return ok({ ok: true, documentId: res.documentId, name: file.name, chunks: res.chunks });
  } catch (e) {
    return fail(errorMessage(e), 500);
  }
}
