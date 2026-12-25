import Link from 'next/link';

/** Fallback card for pages that have no data when the visitor session could not be started. */
export function SignInNotice({ title }: { title: string }) {
  return (
    <section className="card">
      <div className="head">
        <h2>{title}</h2>
        <span className="tag">no session</span>
      </div>
      <div className="empty">
        <b>Reload the page</b>
        If this keeps happening, <Link href="/login" className="cyan">log in</Link> or{' '}
        <Link href="/login?mode=signup" className="cyan">create a free account</Link>.
      </div>
    </section>
  );
}
