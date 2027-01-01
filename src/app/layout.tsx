import type { Metadata, Viewport } from 'next';
import { Toaster } from '@/components/ui/sonner';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { ChiefNav } from '@/components/chief/ChiefNav';
import { UpdateNotice } from '@/components/chief/UpdateNotice';
import { AutoBackup } from '@/components/chief/AutoBackup';
import { UsageTracker } from '@/components/chief/UsageTracker';
import './globals.css';

export const metadata: Metadata = {
  title: 'Chief',
  description: 'Nightly assignment emails, conference prep and evaluations for the chief resident',
  // Private, single-user tool: keep it out of search engines.
  robots: { index: false, follow: false, nocache: true },
  icons: { icon: '/icon-192.png', apple: '/icon-512.png' },
  appleWebApp: { capable: true, title: 'Chief', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
      suppressHydrationWarning
      style={{ fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}
    >
      <body className="min-h-full">
        <ThemeProvider>
          <main className="px-4 py-6 sm:px-6">
            <ChiefNav />
            {children}
          </main>
          <Toaster />
          <UpdateNotice />
          <AutoBackup />
          <UsageTracker />
        </ThemeProvider>
      </body>
    </html>
  );
}
