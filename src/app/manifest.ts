import type { MetadataRoute } from 'next';

/**
 * Lets Chrome install the app with its own window and Dock icon. The installed
 * app is the same site in the same Chrome profile, so it reads the same
 * localStorage. Keep `id` and `start_url`: changing them makes Chrome treat it
 * as a different app.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Chief',
    short_name: 'Chief',
    description: 'Nightly assignment emails, conference prep and evaluations for the chief resident',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F6F1E7',
    theme_color: '#F6F1E7',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
