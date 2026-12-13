type Actor = { agencyId: string; role: string };
type Event = { id: string; name: string };
type Person = { fullName: string; phone: string | null };
export type BridgeDependencies = {
  actor: (authorization: string) => Promise<Actor | null>;
  event: (eventId: string, agencyId: string) => Promise<Event | null>;
  passenger: (passengerId: string, eventId: string, agencyId: string) => Promise<Person | null>;
  connections: Record<string, { url: string; token: string }>;
  origins: string[];
  fetcher?: typeof fetch;
};

export function createReservationHandler(deps: BridgeDependencies) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get('origin');
    const cors = { 'Access-Control-Allow-Origin': origin && deps.origins.includes(origin) ? origin : deps.origins[0],
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store', Vary: 'Origin' };
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (origin && !deps.origins.includes(origin)) return json(403, { error: 'Origen no permitido.' });
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
    if (req.method !== 'POST') return json(405, { error: 'Método no permitido.' });
    try {
      const actor = await deps.actor(req.headers.get('authorization') ?? '');
      if (!actor) return json(401, { error: 'Iniciá sesión en Meetix.' });
      if (!['director_general', 'director_eventos', 'planificador'].includes(actor.role)) return json(403, { error: 'Tu rol no puede solicitar traslados.' });
      const raw = await req.text();
      if (raw.length > 12000) return json(413, { error: 'La solicitud es demasiado grande.' });
      let body: Record<string, unknown>;
      try { body = JSON.parse(raw); } catch { return json(400, { error: 'Solicitud inválida.' }); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json(400, { error: 'Solicitud inválida.' });
      const allowed = ['externalId', 'eventId', 'passengerId', 'scheduledAt', 'origin', 'destination', 'notes'];
      if (Object.keys(body).some(key => !allowed.includes(key))) return json(400, { error: 'La solicitud contiene campos no permitidos.' });
      const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
      if (![body.externalId, body.eventId, body.passengerId].every(value => typeof value === 'string' && uuid.test(value))) return json(400, { error: 'Seleccioná un evento y pasajero válidos.' });
      if (typeof body.scheduledAt !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(body.scheduledAt) || !Number.isFinite(Date.parse(body.scheduledAt))) return json(400, { error: 'Indicá fecha, hora y zona horaria.' });
      if (![body.origin, body.destination].every(value => typeof value === 'string' && value.trim().length > 0 && value.length <= 500) || (body.notes != null && (typeof body.notes !== 'string' || body.notes.length > 2000))) return json(400, { error: 'Revisá origen, destino y observaciones.' });
      const connection = deps.connections[actor.agencyId];
      if (!connection) return json(503, { error: 'La conexión con MovilPro todavía no está configurada para tu agencia.' });
      const target = new URL(connection.url);
      if (target.protocol !== 'https:' || target.username || target.password || target.search || target.hash || !/^mpx_[a-f0-9]{64}$/.test(connection.token)) return json(503, { error: 'La conexión con MovilPro requiere configuración del administrador.' });
      const event = await deps.event(body.eventId as string, actor.agencyId);
      if (!event) return json(404, { error: 'Evento no encontrado o sin acceso.' });
      const passenger = await deps.passenger(body.passengerId as string, event.id, actor.agencyId);
      if (!passenger) return json(404, { error: 'Pasajero no encontrado en el evento.' });
      const response = await (deps.fetcher ?? fetch)(new URL('/api/v1/integrations/meetix/reservations', target), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${connection.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ externalId: body.externalId, externalAgencyId: actor.agencyId, eventId: event.id,
          eventName: event.name, scheduledAt: new Date(body.scheduledAt).toISOString(), origin: (body.origin as string).trim(),
          destination: (body.destination as string).trim(), passengerName: passenger.fullName, passengerPhone: passenger.phone, notes: body.notes ?? null })
      });
      const received = await response.json().catch(() => null);
      if (!response.ok) {
        const status = response.status === 409 ? 409 : response.status === 400 ? 400 : 503;
        return json(status, { error: response.status === 409 ? 'MovilPro informó un conflicto. Reintentá la misma solicitud; si cambiaste sus datos, contactá a despacho.' : 'MovilPro no confirmó la reserva. Conservá esta solicitud y reintentá.' });
      }
      const data = received?.data;
      if (data?.received !== true || data.externalId !== body.externalId || typeof data.reservationId !== 'string') return json(502, { error: 'MovilPro no devolvió una confirmación válida. Reintentá la misma solicitud.' });
      return json(200, { data: { externalId: body.externalId, reservationId: data.reservationId, received: true, duplicate: Boolean(data.duplicate), cancelled: Boolean(data.cancelled), dispatched: Boolean(data.dispatched) } });
    } catch {
      return json(503, { error: 'No se pudo confirmar la reserva. Reintentá la misma solicitud para evitar duplicados.' });
    }
  };
}
