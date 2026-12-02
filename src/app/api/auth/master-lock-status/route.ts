import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase';
import { masterCodeAccountKey } from '@/lib/master-code-account';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const identifier = new URL(request.url).searchParams.get('username')?.trim().toLowerCase();
  if (!identifier) return NextResponse.json({ locked: false, retryAfterSeconds: 0 }, { headers: { 'Cache-Control': 'no-store' } });
  const admin = createAdminClient();
  let key: string | null;
  try { key = await masterCodeAccountKey(admin, identifier); } catch {
    return NextResponse.json({ message: 'Unable to check master code lockout.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!key) return NextResponse.json({ locked: false, retryAfterSeconds: 0 }, { headers: { 'Cache-Control': 'no-store' } });
  const { data, error } = await admin.rpc('master_code_account_lock_status', { p_identifier: key });
  if (error || !data || typeof data.locked !== 'boolean') return NextResponse.json({ message: 'Unable to check master code lockout.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  return NextResponse.json({ locked: data.locked, retryAfterSeconds: data.retry_after_seconds || 0 }, { headers: { 'Cache-Control': 'no-store' } });
}
