import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const { data, error } = await createAdminClient().rpc('master_code_lock_status');
  if (error || !data || typeof data.locked !== 'boolean') return NextResponse.json({ message: 'Unable to check master code lockout.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  return NextResponse.json({ locked: data.locked, retryAfterSeconds: data.retry_after_seconds || 0 }, { headers: { 'Cache-Control': 'no-store' } });
}
