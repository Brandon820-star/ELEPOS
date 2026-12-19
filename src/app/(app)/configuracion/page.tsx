'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

const KEYS = [
  'company_name',
  'company_legal_name',
  'company_nit',
  'company_address',
  'company_phone',
  'company_email',
  'petty_cash_base',
  'management_pin',
  'business_logo_path',
  'elepos_logo_path',
] as const;

export default function ConfiguracionPage() {
  const supabase = createClient();
  const [form, setForm] = useState<Record<string, string>>({});
  const [businessLogoUrl, setBusinessLogoUrl] = useState<string | null>(null);
  const [eleposLogoUrl, setEleposLogoUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function loadSigned(path: string, setter: (u: string | null) => void) {
    if (!path) {
      setter(null);
      return;
    }
    const { data } = await supabase.storage.from('receipts').createSignedUrl(path, 3600);
    setter(data?.signedUrl || null);
  }

  async function loadSettings() {
    const { data } = await supabase
      .from('app_settings')
      .select('key, value')
      .in('key', [...KEYS]);

    const map: Record<string, string> = {};
    for (const row of data || []) {
      map[row.key] = String(row.value ?? '');
    }
    setForm(map);
    await Promise.all([
      loadSigned(map.business_logo_path || '', setBusinessLogoUrl),
      loadSigned(map.elepos_logo_path || '', setEleposLogoUrl),
    ]);
  }

  useEffect(() => {
    void loadSettings();
  }, []);

  async function saveAll(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);

    try {
      for (const key of KEYS) {
        if (key.endsWith('_logo_path')) continue;
        await supabase.from('app_settings').upsert({
          key,
          value: form[key] ?? '',
          updated_at: new Date().toISOString(),
        });
      }
      setMsg('Configuración guardada. Recarga la página para ver el nuevo nombre en el encabezado.');
    } catch (err: any) {
      setMsg(`Error guardando configuración: ${err?.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function uploadLogo(kind: 'business' | 'elepos', file: File) {
    setMsg(null);
    const ext = file.name.split('.').pop() || 'png';
    const path = `logos/${kind}_${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from('receipts')
      .upload(path, file, { upsert: true });

    if (upErr) {
      setMsg(`Error subiendo logo: ${upErr.message}`);
      return;
    }

    const key = kind === 'business' ? 'business_logo_path' : 'elepos_logo_path';
    await supabase.from('app_settings').upsert({
      key,
      value: path,
      updated_at: new Date().toISOString(),
    });

    setForm((prev) => ({ ...prev, [key]: path }));
    await loadSigned(path, kind === 'business' ? setBusinessLogoUrl : setEleposLogoUrl);
    setMsg(kind === 'business' ? 'Logo de la empresa actualizado.' : 'Logo de ELEPOS actualizado.');
  }

  return (
    <main className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold">Configuración</h1>
        <p className="text-sm text-muted">
          Datos de la empresa, logos independientes, base de caja menor y clave de gerencia.
        </p>
      </div>

      {msg && (
        <p className="p-3 rounded-lg bg-slate-800 border border-amber-500/40 text-amber-200 text-sm">
          {msg}
        </p>
      )}

      <form onSubmit={saveAll} className="bg-slate-900 p-4 rounded-xl border border-slate-700 space-y-4">
        <h2 className="font-semibold">Datos de la empresa</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div>
            <label className="label" htmlFor="company_name">Nombre comercial</label>
            <input
              id="company_name"
              value={form.company_name ?? ''}
              onChange={(e) => setForm((p) => ({ ...p, company_name: e.target.value }))}
              placeholder="Ej. Copabanana"
              className="input"
            />
          </div>
          <div>
            <label className="label" htmlFor="company_legal_name">Razón social</label>
            <input
              id="company_legal_name"
              value={form.company_legal_name ?? ''}
              onChange={(e) => setForm((p) => ({ ...p, company_legal_name: e.target.value }))}
              className="input"
            />
          </div>
          <div>
            <label className="label" htmlFor="company_nit">NIT</label>
            <input
              id="company_nit"
              value={form.company_nit ?? ''}
              onChange={(e) => setForm((p) => ({ ...p, company_nit: e.target.value }))}
              className="input"
            />
          </div>
          <div>
            <label className="label" htmlFor="company_phone">Teléfono</label>
            <input
              id="company_phone"
              value={form.company_phone ?? ''}
              onChange={(e) => setForm((p) => ({ ...p, company_phone: e.target.value }))}
              className="input"
            />
          </div>
          <div>
            <label className="label" htmlFor="company_address">Dirección</label>
            <input
              id="company_address"
              value={form.company_address ?? ''}
              onChange={(e) => setForm((p) => ({ ...p, company_address: e.target.value }))}
              className="input"
            />
          </div>
          <div>
            <label className="label" htmlFor="company_email">Correo electrónico</label>
            <input
              id="company_email"
              type="email"
              value={form.company_email ?? ''}
              onChange={(e) => setForm((p) => ({ ...p, company_email: e.target.value }))}
              className="input"
            />
          </div>
        </div>

        <h2 className="font-semibold pt-2 border-t border-slate-800">Caja y seguridad</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div>
            <label className="label" htmlFor="petty_cash_base">Base inicial de caja menor (COP)</label>
            <input
              id="petty_cash_base"
              inputMode="decimal"
              value={form.petty_cash_base ?? '100000'}
              onChange={(e) => setForm((p) => ({ ...p, petty_cash_base: e.target.value }))}
              className="input"
            />
          </div>
          <div>
            <label className="label" htmlFor="management_pin">Clave de gerencia (PIN)</label>
            <input
              id="management_pin"
              value={form.management_pin ?? ''}
              onChange={(e) => setForm((p) => ({ ...p, management_pin: e.target.value }))}
              className="input"
            />
          </div>
        </div>

        <button disabled={saving} className="btn w-full">
          {saving ? 'Guardando…' : 'Guardar configuración'}
        </button>
      </form>

      {/* Logos independientes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-slate-900 p-4 rounded-xl border border-slate-700 space-y-3">
          <h2 className="font-semibold text-sm">Logo de la empresa</h2>
          {businessLogoUrl ? (
            <img
              src={businessLogoUrl}
              alt="Logo de la empresa"
              className="h-24 w-auto object-contain rounded bg-slate-800 p-2"
            />
          ) : (
            <p className="text-xs text-muted">Sin logo cargado.</p>
          )}
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadLogo('business', f);
            }}
            className="text-xs"
          />
        </div>

        <div className="bg-slate-900 p-4 rounded-xl border border-slate-700 space-y-3">
          <h2 className="font-semibold text-sm">Logo de ELEPOS</h2>
          {eleposLogoUrl ? (
            <img
              src={eleposLogoUrl}
              alt="Logo de ELEPOS"
              className="h-24 w-auto object-contain rounded bg-slate-800 p-2"
            />
          ) : (
            <p className="text-xs text-muted">Sin logo cargado.</p>
          )}
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadLogo('elepos', f);
            }}
            className="text-xs"
          />
        </div>
      </div>
    </main>
  );
}
