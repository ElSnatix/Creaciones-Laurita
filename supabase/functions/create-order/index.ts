// Deno entry: wiring only. The logic and its tests live in ../_shared.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleCreateOrder } from '../_shared/createOrder.ts';

let client: ReturnType<typeof createClient> | null = null;
// Created on first use, so missing configuration is reported by the handler instead of crashing.
const server = () =>
  (client ??= createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  }));

Deno.serve((request) =>
  handleCreateOrder(request, {
    env: Deno.env.toObject(),
    rpc: (name, args) => server().rpc(name, args),
    userId: async (token) => (await server().auth.getUser(token)).data.user?.id ?? null,
    log: (message) => console.error(message),
  }),
);
