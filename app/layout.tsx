import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'Ringeliste', description: 'Upload leads og ring dem op med ét klik' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="da">
      <body>{children}</body>
    </html>
  );
}
