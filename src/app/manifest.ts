import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'IDH IM Case Tracker',
    short_name: 'IM Tracker',
    description: 'Case logbook and training portfolio for IDH Internal Medicine residents',
    start_url: '/',
    display: 'standalone',
    background_color: '#f3f5f8',
    theme_color: '#16294f',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
