import { TopBar } from '@/components/TopBar';
import { config } from '@/config';
import { getPageActor, getTrialState } from '@/lib/guest';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await getPageActor().catch((e) => {
    console.error('[layout] could not load the visitor:', e);
    return null;
  });

  let trial: { remaining: number; limit: number } | null = null;
  if (actor?.isGuest) {
    try {
      const state = await getTrialState(actor.user.id);
      trial = { remaining: state.remaining, limit: state.limit };
    } catch (e) {
      console.error('[layout] could not load the trial state:', e);
    }
  }

  return (
    <div className="shell">
      <TopBar
        email={actor?.user.email ?? null}
        isGuest={actor?.isGuest ?? true}
        trial={trial}
        aiReady={Boolean(config.aiApiKey)}
      />
      <main className="wrap">{children}</main>
    </div>
  );
}
