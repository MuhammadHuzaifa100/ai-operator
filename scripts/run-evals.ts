// CLI: bun run evals [email] — runs the 20-sample test set for a user and writes a row to `evals`.
import { eq } from 'drizzle-orm';
import { getDb, getPool } from '../src/db';
import { users } from '../src/db/schema';
import { runEvalSet } from '../src/evals/run';
import { formatUsd } from '../src/ai/cost';

const email = (process.argv[2] ?? 'demo@ai-operator.dev').toLowerCase();

try {
  const db = getDb();
  const [user] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.email, email)).limit(1);
  if (!user) {
    console.error(`No user with email ${email}. Run "bun run seed" first or create the account in the app.`);
    process.exit(1);
  }

  console.log(`Running the 20-sample test set for ${user.email} …`);
  const row = await runEvalSet({
    userId: user.id,
    onProgress: (p) => {
      console.log(`  [${String(p.done).padStart(2)}/${p.total}] ${p.passed ? 'PASS' : 'FAIL'}  ${p.name}${p.detail ? ` — ${p.detail}` : ''}`);
    },
  });

  console.log('');
  console.log(`Score: ${row.passed}/${row.total} (${Math.round((row.passed / row.total) * 100)}%)`);
  console.log(`Avg latency per job: ${(row.avgLatencyMs / 1000).toFixed(2)} s`);
  console.log(`Avg cost per job: ${formatUsd(row.avgCostUsd)}`);
  console.log(`Failures: ${row.failures.length}`);
  for (const f of row.failures) console.log(`  - ${f.name}: ${f.reason}`);
} catch (e) {
  console.error('Eval run failed:', e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await getPool().end().catch(() => undefined);
}
