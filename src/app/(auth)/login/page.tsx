import { LoginForm } from './login-form';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-10">
      <h1 className="font-display text-4xl font-bold leading-tight">Inventario del bar</h1>
      <p className="mt-2 mb-8 text-muted">Entra con la cuenta que te creó un socio.</p>
      {error === 'inactivo' && (
        <p role="alert" className="notice-error mb-4">Tu cuenta está desactivada. Habla con un socio.</p>
      )}
      <LoginForm />
    </main>
  );
}
