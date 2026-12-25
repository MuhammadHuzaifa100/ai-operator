import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/LoginForm';
import { getSessionUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const POINTS: [string, string][] = [
  ['01', 'Ask your documents. Answers cite the exact file and page, or say “I don’t know”.'],
  ['02', 'Extract data. Invoices, resumes and reports come back as a strict, editable table with CSV export.'],
  ['03', 'Multi-step jobs. Hand over a goal; the app plans steps, runs tools and streams each one live.'],
  ['04', 'One engine. Every model call is logged with its prompt version, cost and latency. Quality is measured, not claimed.'],
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const user = await getSessionUser();
  if (user) redirect('/home');
  const sp = await searchParams;
  const initialMode = sp.mode === 'signup' ? 'signup' : 'signin';

  return (
    <main className="login-wrap">
      <div className="login-grid">
        <section className="login-hero">
          <Link href="/" className="brand">
            <span className="dot" /> AI Operator
          </Link>
          <h1>Hand in work. The AI does it.</h1>
          <p className="sub">
            One shared engine behind four job types. Upload a file, ask a question, or hand over a goal. Every answer
            shows its sources, its cost and the prompt version that produced it.
          </p>
          <ul className="login-points">
            {POINTS.map(([k, text]) => (
              <li key={k}>
                <span className="k">{k}</span>
                <span>{text}</span>
              </li>
            ))}
          </ul>
          <div style={{ marginTop: 22 }}>
            <Link href="/" className="btn-link">
              ← Try it first without an account
            </Link>
          </div>
        </section>
        <LoginForm initialMode={initialMode} />
      </div>
    </main>
  );
}
