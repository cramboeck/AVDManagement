import type { Metadata } from 'next';
// Schrift lokal aus dem npm-Paket (SIL OFL): kein Abruf bei Google beim Bauen oder im Browser
import '@fontsource-variable/inter';
import './globals.css';
import { Providers } from '@/components/providers';

export const metadata: Metadata = {
  title: 'ZeroStress Cockpit',
  description: 'Multi-Tenant Management Console for Microsoft Cloud',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="de" suppressHydrationWarning>
      <body className="font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
