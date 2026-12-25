// Seed: creates the demo user and loads the 3 sample documents for them (parse → chunk → embed).
// Usage: bun run seed
import fs from 'node:fs';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { getDb, getPool } from '../src/db';
import { documents, users } from '../src/db/schema';
import { hashPassword } from '../src/lib/password';
import { ingestDocument } from '../src/ingest/pipeline';
import { checkUpload } from '../src/ai/guard';
import { config } from '../src/config';
import { makeAllSamples } from './make-samples';
import { MAIN_SAMPLES } from './sample-content';

const DEMO_EMAIL = 'demo@ai-operator.dev';
const DEMO_PASSWORD = 'demo1234';

async function main() {
  const db = getDb();

  // 1. Demo user
  let [user] = await db.select().from(users).where(eq(users.email, DEMO_EMAIL)).limit(1);
  if (!user) {
    [user] = await db
      .insert(users)
      .values({ email: DEMO_EMAIL, passwordHash: await hashPassword(DEMO_PASSWORD) })
      .returning();
    console.log(`Created demo user ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  } else {
    console.log(`Demo user already exists: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  }

  // 2. Sample PDFs
  const written = await makeAllSamples();
  console.log(`Sample PDFs ready (${written.length}).`);

  // 3. Ingest the 3 sample documents for the demo user
  if (!config.aiApiKey) {
    console.log('AI_API_KEY is not set. Sample files are on disk, but they were not embedded.');
    console.log('Set AI_API_KEY (or AI_BASE_URL for a local OpenAI-compatible server) and run "bun run seed" again.');
    return;
  }

  for (const s of MAIN_SAMPLES) {
    const existing = await db
      .select({ id: documents.id, status: documents.status })
      .from(documents)
      .where(and(eq(documents.userId, user.id), eq(documents.name, s.file), eq(documents.isSample, true)))
      .limit(1);
    if (existing[0]?.status === 'ready') {
      console.log(`  ${s.file}: already loaded`);
      continue;
    }
    if (existing[0]) await db.delete(documents).where(eq(documents.id, existing[0].id));
    const bytes = fs.readFileSync(path.join(process.cwd(), 'samples', s.file));
    const chk = checkUpload({ name: s.file, type: '', size: bytes.length });
    if (!chk.ok) {
      console.log(`  ${s.file}: ${chk.message}`);
      continue;
    }
    const res = await ingestDocument({
      userId: user.id,
      name: s.file,
      mime: chk.mime,
      kind: chk.kind,
      bytes,
      isSample: true,
    });
    console.log(`  ${s.file}: ${res.status} (${res.chunks} chunks)${res.error ? ' — ' + res.error : ''}`);
  }
}

try {
  await main();
} catch (e) {
  console.error('Seed failed:', e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await getPool().end().catch(() => undefined);
}
