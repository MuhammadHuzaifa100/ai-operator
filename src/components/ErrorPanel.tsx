import { RefreshButton } from './RefreshButton';

export function ErrorPanel({ title, message }: { title: string; message: string }) {
  return (
    <div className="card">
      <div className="banner err" style={{ marginBottom: 12 }}>
        <div>
          <b>{title}</b>
          <div style={{ marginTop: 3 }}>{message}</div>
        </div>
      </div>
      <RefreshButton />
    </div>
  );
}
