export function StatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase();
  let cls = 'badge';
  let label = s;
  if (s === 'done' || s === 'ok' || s === 'ready') {
    cls = 'badge badge-ok';
    label = s === 'ok' ? 'ok' : s;
  } else if (s === 'failed' || s === 'error') {
    cls = 'badge badge-fail';
  } else if (s === 'running' || s === 'processing') {
    cls = 'badge badge-run';
  } else if (s === 'refused') {
    cls = 'badge';
    label = 'refused';
  }
  return <span className={cls}>{label}</span>;
}

export function TypeBadge({ type }: { type: string }) {
  return <span className="badge badge-type">{type}</span>;
}
