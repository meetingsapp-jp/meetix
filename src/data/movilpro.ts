import { supabase } from '../lib/supabaseClient';

export type ReservationRequest = { externalId: string; eventId: string; passengerId: string; scheduledAt: string; origin: string; destination: string; notes: string | null };
export type ReservationReceipt = { externalId: string; reservationId: string; received: boolean; duplicate: boolean; cancelled: boolean; dispatched: boolean };
export async function requestMovilproReservation(request: ReservationRequest): Promise<ReservationReceipt> {
  if (!supabase) throw new Error('Iniciá sesión para solicitar una reserva.');
  const { data, error } = await supabase.functions.invoke('movilpro-reservations', { body: request });
  if (error || !data?.data?.received) {
    let message = data?.error;
    if (!message && error?.context instanceof Response) {
      const body = await error.context.json().catch(() => null);
      message = body?.error;
    }
    throw new Error(message ?? 'No se confirmó la reserva. Reintentá la misma solicitud.');
  }
  return data.data as ReservationReceipt;
}
