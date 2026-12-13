import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createReservationHandler } from '../supabase/functions/movilpro-reservations/handler.ts';

const agencyId = randomUUID(), eventId = randomUUID(), passengerId = randomUUID();
const credential = `mpx_${randomBytes(32).toString('hex')}`;
const payload = () => ({ externalId: randomUUID(), eventId, passengerId, scheduledAt: '2032-03-04T10:00:00-03:00', origin: 'A', destination: 'B', notes: null });
function dependencies(changes = {}) {
  return {
    actor: async () => ({ agencyId, role: 'planificador' }),
    event: async (id, agency) => agency === agencyId && id === eventId ? { id, name: 'Trusted event' } : null,
    passenger: async (id, event, agency) => id === passengerId && event === eventId && agency === agencyId ? { fullName: 'Trusted passenger', phone: null } : null,
    connections: { [agencyId]: { url: 'https://movilpro.example', token: credential } },
    origins: ['https://meetixapp.pages.dev'],
    fetcher: async (_url, options) => {
      const body = JSON.parse(options.body);
      return Response.json({ data: { received: true, externalId: body.externalId, reservationId: 'fixture-reservation' } }, { status: 201 });
    }, ...changes
  };
}
function request(body = payload(), changes = {}) {
  return new Request('https://edge.example', { method: 'POST', headers: { authorization: 'Bearer fictional-session', origin: 'https://meetixapp.pages.dev' }, body: JSON.stringify(body), ...changes });
}
test('forwards trusted identity and metadata; never exposes server credential', async () => {
  let forwarded;
  const response = await createReservationHandler(dependencies({ fetcher: async (url, options) => {
    assert.equal(url.href, 'https://movilpro.example/api/v1/integrations/meetix/reservations');
    assert.equal(options.headers.Authorization, `Bearer ${credential}`); assert.equal(options.redirect, 'error');
    forwarded = JSON.parse(options.body);
    return Response.json({ data: { received: true, externalId: forwarded.externalId, reservationId: 'fixture' } }, { status: 201 });
  } }))(request());
  assert.equal(response.status, 200); const body = await response.text(); assert.equal(body.includes(credential), false);
  assert.equal(forwarded.externalAgencyId, agencyId); assert.equal(forwarded.eventName, 'Trusted event');
  assert.equal(forwarded.passengerName, 'Trusted passenger'); assert.equal(forwarded.scheduledAt, '2032-03-04T13:00:00.000Z');
});
for (const [name, change, status] of [
  ['no session', { actor: async () => null }, 401],
  ['coordinator role', { actor: async () => ({ agencyId, role: 'guia_coordinador' }) }, 403],
  ['unknown role', { actor: async () => ({ agencyId, role: 'admin' }) }, 403],
  ['agency not configured', { connections: {} }, 503],
  ['event forbidden', { event: async () => null }, 404],
  ['passenger forbidden', { passenger: async () => null }, 404],
  ['transport unavailable', { fetcher: async () => { throw new Error('private server detail'); } }, 503],
  ['provider conflict', { fetcher: async () => Response.json({ error: 'private detail' }, { status: 409 }) }, 409],
  ['provider malformed confirmation', { fetcher: async () => Response.json({ data: { received: false } }) }, 502]
]) test(name, async () => {
  const response = await createReservationHandler(dependencies(change))(request());
  assert.equal(response.status, status); assert.equal((await response.text()).includes('private'), false);
});
for (const [name, body] of [
  ['agency spoof', { ...payload(), agencyId: randomUUID() }],
  ['identity spoof', { ...payload(), passengerName: 'Forged name' }],
  ['unscoped identifier', { ...payload(), eventId: randomUUID() }],
  ['missing zone', { ...payload(), scheduledAt: '2032-03-04T10:00:00' }],
  ['invalid date', { ...payload(), scheduledAt: 'badZ' }],
  ['large address', { ...payload(), origin: 'a'.repeat(501) }]
]) test(name, async () => {
  const response = await createReservationHandler(dependencies())(request(body));
  assert.equal(response.status, name === 'unscoped identifier' ? 404 : 400);
});
test('rejects foreign browser origins', async () => {
  const response = await createReservationHandler(dependencies())(request(payload(), { headers: { origin: 'https://untrusted.example' } }));
  assert.equal(response.status, 403);
});
test('rejects HTTP and embedded credentials in configured target', async () => {
  for (const url of ['http://movilpro.example', 'https://user:pass@movilpro.example']) {
    const response = await createReservationHandler(dependencies({ connections: { [agencyId]: { url, token: credential } } }))(request());
    assert.equal(response.status, 503);
  }
});
