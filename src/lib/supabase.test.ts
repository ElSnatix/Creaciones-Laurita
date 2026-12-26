import type { SupabaseClient } from '@supabase/supabase-js';
import { expect, test } from 'vitest';
import { supabaseBackend } from './supabase';

const answering = (error: unknown) =>
  supabaseBackend({
    auth: {
      onAuthStateChange: () => {},
      signUp: async () => ({ error }),
      signInWithPassword: async () => ({ error }),
      resetPasswordForEmail: async () => ({ error }),
    },
  } as unknown as SupabaseClient);

test('answers that would reveal a registered email look like success', async () => {
  for (const code of ['user_already_exists', 'email_exists', 'over_email_send_rate_limit']) {
    await answering({ code }).signUp('a@example.com', 'clave-segura');
    await answering({ code }).requestPasswordReset('a@example.com');
  }
});

test('connection failures and rejected credentials are reported', async () => {
  const offline = { name: 'AuthRetryableFetchError' };
  await expect(answering(offline).requestPasswordReset('a@example.com')).rejects.toBe(offline);
  await expect(answering(offline).signUp('a@example.com', 'clave-segura')).rejects.toBe(offline);
  const bad = { code: 'invalid_credentials' };
  await expect(answering(bad).signIn('a@example.com', 'x')).rejects.toBe(bad);
  const weak = { code: 'weak_password' };
  await expect(answering(weak).signUp('a@example.com', 'clave-segura')).rejects.toBe(weak);
});
