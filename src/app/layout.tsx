import type { Metadata, Viewport } from 'next';
import { ServiceWorkerRegistration } from '@/components/ServiceWorkerRegistration';
import { asset } from '@/lib/base-path';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'IDH IM Case Tracker', template: '%s · IDH IM Case Tracker' },
  description: 'Clinical case logbook and training portfolio, Department of Internal Medicine, Iloilo Doctors’ Hospital',
  applicationName: 'IDH IM Case Tracker',
  appleWebApp: { capable: true, title: 'IM Tracker', statusBarStyle: 'default' },
  robots: { index: false, follow: false },
  icons: { apple: asset('/icons/apple-touch-icon.png') },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#16294f' },
    { media: '(prefers-color-scheme: dark)', color: '#0a1120' },
  ],
};

// Static hosting cannot send security headers, so the page sets what it can itself: a content security policy that
// only lets it talk to its own files and the Supabase project, and a guard against being framed by another site.
const supabaseOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').origin;
  } catch {
    return '';
  }
})();
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseOrigin} ${supabaseOrigin.replace(/^http/, 'ws')}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

// Applies the saved theme before first paint (light, dark, or follow the device); refuses to run inside a frame.
const themeScript = `if(window.top!==window.self){window.top.location=window.self.location}try{var t=localStorage.getItem('theme');var d=t==='dark'||(!t||t==='system')&&matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.classList.toggle('dark',d)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta httpEquiv="Content-Security-Policy" content={csp} />
        <meta name="referrer" content="strict-origin-when-cross-origin" />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh font-sans antialiased">
        {children}
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
