import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { adminLoginAction } from '@/app/actions/admin';
import { AdminLoginForm } from '@/components/admin-forms';
import { hasAdminSession } from '@/lib/admin';

export const metadata: Metadata = { title: 'Console opérateur', robots: { index: false, follow: false } };

export default async function AdminLoginPage() {
  if (await hasAdminSession()) redirect('/fr/admin');
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center px-4 py-10">
      <section className="glass p-6 sm:p-8">
        <h1 className="font-display mb-1 text-2xl font-semibold tracking-tight">Console opérateur</h1>
        <p className="mb-6 text-sm text-muted">Accès réservé. Mot de passe et code à usage unique requis.</p>
        <AdminLoginForm action={adminLoginAction} />
      </section>
    </main>
  );
}
