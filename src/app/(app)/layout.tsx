import { redirect } from 'next/navigation';
import { TopBar } from '@/components/TopBar';
import { config } from '@/config';
import { getSessionUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  return (
    <div className="shell">
      <TopBar email={user.email} aiReady={Boolean(config.aiApiKey)} />
      <main className="wrap">{children}</main>
    </div>
  );
}
