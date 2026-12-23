import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 10 * 60 * 1000; // 10 minutos
const attemptsMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = attemptsMap.get(key);
  if (!entry || now > entry.resetAt) {
    attemptsMap.set(key, { count: 0, resetAt: now + WINDOW_MS });
    return true;
  }
  return entry.count < MAX_ATTEMPTS;
}

function recordFailedAttempt(key: string) {
  const now = Date.now();
  const entry = attemptsMap.get(key);
  if (!entry || now > entry.resetAt) {
    attemptsMap.set(key, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearAttempts(key: string) {
  attemptsMap.delete(key);
}

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  }

  const rateKey = `void_pin:${user.id}`;
  if (!checkRateLimit(rateKey)) {
    return NextResponse.json(
      { error: 'Demasiados intentos fallidos. Espera 10 minutos para volver a intentar.' },
      { status: 429 }
    );
  }

  let body: { itemId?: string; pin?: string; reason?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Cuerpo de petición inválido' }, { status: 400 });
  }

  const itemId = String(body.itemId ?? '').trim();
  const pin = String(body.pin ?? '').trim();
  const reason = String(body.reason ?? '').trim();

  if (!itemId || !pin || reason.length < 3) {
    return NextResponse.json(
      { error: 'Completa el ítem, el PIN y el motivo de anulación.' },
      { status: 400 }
    );
  }

  const { data, error } = await supabase.rpc('void_item_with_pin', {
    p_item_id: itemId,
    p_pin: pin,
    p_reason: reason,
  });

  if (error) {
    if (error.message.includes('PIN_INVALIDO')) {
      recordFailedAttempt(rateKey);
      return NextResponse.json({ error: 'PIN de gerencia incorrecto.' }, { status: 403 });
    }
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  clearAttempts(rateKey);
  return NextResponse.json({ ok: true, result: data });
}
