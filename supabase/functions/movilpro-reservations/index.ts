import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { createReservationHandler } from './handler.ts';

Deno.serve(async req => {
  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  let connections = {};
  try { connections = JSON.parse(Deno.env.get('MOVILPRO_CONNECTIONS') ?? '{}'); } catch { /* Disabled until valid configuration exists. */ }
  return createReservationHandler({
    connections,
    origins: (Deno.env.get('MEETIX_ALLOWED_ORIGINS') ?? 'https://meetixapp.pages.dev').split(',').map(value => value.trim()).filter(Boolean),
    actor: async () => {
      const { data: { user }, error } = await caller.auth.getUser();
      if (error || !user) return null;
      const { data, error: profileError } = await caller.from('app_users').select('agency_id,role').eq('auth_user_id', user.id).maybeSingle();
      return profileError || !data ? null : { agencyId: data.agency_id, role: data.role };
    },
    event: async (id, agencyId) => {
      const { data, error } = await caller.from('events').select('id,name').eq('id', id).eq('agency_id', agencyId).maybeSingle();
      return error ? null : data;
    },
    passenger: async (id, eventId, agencyId) => {
      const { data, error } = await caller.from('passengers').select('id,person:people(full_name,phone)').eq('id', id).eq('event_id', eventId).eq('agency_id', agencyId).maybeSingle();
      if (error || !data?.person) return null;
      const person = Array.isArray(data.person) ? data.person[0] : data.person;
      return person ? { fullName: person.full_name, phone: person.phone } : null;
    }
  })(req);
});
