import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ELEPOS',
  description: 'Sistema de gestión e inventario',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
