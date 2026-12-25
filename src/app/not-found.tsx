import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="wrap">
      <div className="label" style={{ marginBottom: 10 }}>404</div>
      <h1 style={{ fontSize: 28, letterSpacing: '-0.03em', margin: '0 0 8px' }}>This page does not exist.</h1>
      <p className="sub" style={{ marginBottom: 18 }}>The job you are looking for may have been removed, or the link is wrong.</p>
      <Link href="/home" className="btn btn-primary">Back to the dashboard</Link>
    </main>
  );
}
