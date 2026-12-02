import { createAdminClient } from '@/lib/supabase';

// Login accepts usernames, display names and email addresses. Resolve all of
// them to the same account key so aliases cannot create separate lockouts.
export async function masterCodeAccountKey(admin: ReturnType<typeof createAdminClient>, identifier: string): Promise<string | null> {
  const { data, error } = await admin.rpc('resolve_login_email', { input_username: identifier.trim() });
  if (error) throw new Error('Account lookup unavailable');
  return typeof data === 'string' && data.trim() ? data.trim().toLowerCase() : null;
}
