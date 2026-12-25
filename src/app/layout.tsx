import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI Operator',
  description: 'Hand in work. The AI does it. Ask your documents, extract data, run multi-step jobs.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
