import type { NextConfig } from 'next';

// The app is a static site: every page is plain HTML and JavaScript, and all data goes straight from the browser to
// Supabase, where row-level security and the workflow functions decide what each signed-in user may see and do.
// It can therefore be served by GitHub Pages or any web server. NEXT_PUBLIC_BASE_PATH is the folder it is served
// from (GitHub Pages: /IDH-IM-CASE-TRACKER).
const nextConfig: NextConfig = {
  output: 'export',
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
