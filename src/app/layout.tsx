import type { Metadata, Viewport } from 'next';
import { ServiceWorkerRegistration } from '@/components/ServiceWorkerRegistration';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'IDH IM Case Tracker', template: '%s · IDH IM Case Tracker' },
  description: 'Clinical case logbook and training portfolio, Department of Internal Medicine, Iloilo Doctors’ Hospital',
  applicationName: 'IDH IM Case Tracker',
  appleWebApp: { capable: true, title: 'IM Tracker', statusBarStyle: 'default' },
  robots: { index: false, follow: false },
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

// Applies the saved theme before first paint (light, dark, or follow the device).
const themeScript = `try{var t=localStorage.getItem('theme');var d=t==='dark'||(!t||t==='system')&&matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.classList.toggle('dark',d)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
      </head>
      <body className="min-h-dvh font-sans antialiased">
        {children}
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
