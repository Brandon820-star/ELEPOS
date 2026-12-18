import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Inventario del bar',
    short_name: 'Inventario',
    description: 'Inventario, entradas por factura y auditoría',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#14181B',
    theme_color: '#14181B',
    lang: 'es-CO',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
