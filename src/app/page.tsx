import Link from 'next/link';
import { config } from '@/config';
import { getSessionUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const FEATURES: { href: string; tag: string; title: string; desc: string; cta: string }[] = [
  {
    href: '/ask',
    tag: 'Ask',
    title: 'Ask your documents',
    desc: 'Upload a PDF, text or markdown file and ask questions. Every answer cites the exact file and page, or says “I don’t know”.',
    cta: 'Try Ask',
  },
  {
    href: '/extract',
    tag: 'Extract',
    title: 'Turn files into clean fields',
    desc: 'Drop an invoice, resume or report. Get a strict, editable table of the fields you pick, with CSV export.',
    cta: 'Try Extract',
  },
  {
    href: '/workflow',
    tag: 'Workflow',
    title: 'Hand over a goal',
    desc: 'Give one goal and up to five files. The app plans the steps, runs the tools and streams each step live into a saved document.',
    cta: 'Try Workflow',
  },
];

const MORE: { href: string; label: string; desc: string }[] = [
  { href: '/quality', label: 'Quality', desc: 'A fixed 20-sample score.' },
  { href: '/runs', label: 'Runs', desc: 'Every model call and its cost.' },
  { href: '/models', label: 'Models', desc: 'Which model does what, and why.' },
  { href: '/system', label: 'System', desc: 'The pipeline end to end.' },
];

export default async function LandingPage() {
  const user = await getSessionUser().catch(() => null);

  return (
    <main>
      <header className="top">
        <Link href="/" className="brand">
          <span className="dot" /> AI Operator
        </Link>
        <div className="right">
          {user ? (
            <Link href="/home" className="btn btn-sm btn-primary">
              Open app
            </Link>
          ) : (
            <>
              <Link href="/login" className="btn btn-sm btn-ghost">
                Log in
              </Link>
              <Link href="/login?mode=signup" className="btn btn-sm btn-primary">
                Sign up
              </Link>
            </>
          )}
        </div>
      </header>

      <section className="landing-hero">
        <div className="label">ai operator · works on your files</div>
        <h1>
          Hand in work.
          <br />
          The AI does it.
        </h1>
        <p className="sub">
          Ask your documents, extract data, or hand over a multi-step goal. Try every feature without an account — you
          get {config.guestTrialLimit} free tries. Sign in only when you want to keep your work.
        </p>
        <div className="landing-cta">
          <Link href="/ask" className="btn btn-primary">
            Ask a question
          </Link>
          <Link href="/extract" className="btn">Extract a file</Link>
          <Link href="/workflow" className="btn">Run a workflow</Link>
        </div>
        <div className="label" style={{ marginTop: 16 }}>
          no account needed · {config.guestTrialLimit} free tries · sign in from the top-right corner
        </div>
      </section>

      <section className="feat-grid" aria-label="Features">
        {FEATURES.map((f) => (
          <div key={f.href} className="feat">
            <div className="label">{f.tag}</div>
            <h3>{f.title}</h3>
            <p>{f.desc}</p>
            <Link href={f.href} className="go">
              {f.cta} →
            </Link>
          </div>
        ))}
      </section>

      <section className="feat-grid feat-grid-4" aria-label="More pages">
        {MORE.map((m) => (
          <Link key={m.href} href={m.href} className="feat feat-sm">
            <div className="label">{m.label}</div>
            <p>{m.desc}</p>
            <span className="go">Open →</span>
          </Link>
        ))}
      </section>

      <footer className="landing-foot">
        <div>
          one engine <b>ask · extract · workflow</b>
        </div>
        <div>
          every call logged <b>cost · latency · prompt version</b>
        </div>
        <div>
          your files <b>stay in your account</b>
        </div>
      </footer>
    </main>
  );
}
