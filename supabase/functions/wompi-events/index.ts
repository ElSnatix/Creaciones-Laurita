// Deno entry: wiring only. The logic and its tests live in ../_shared.
// Deploy without the JWT check: Wompi has no token, the event checksum authenticates it.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleWompiEvent } from '../_shared/wompiEvents.ts';

let client: ReturnType<typeof createClient> | null = null;
const server = () =>
  (client ??= createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  }));

Deno.serve((request) =>
  handleWompiEvent(request, {
    env: Deno.env.toObject(),
    rpc: (name, args) => server().rpc(name, args),
    fetch,
    log: (message) => console.error(message),
  }),
);
