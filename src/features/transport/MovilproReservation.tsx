import { useRef, useState, type FormEvent } from 'react';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import { Field, inputClass } from '../../components/ui/Field';
import type { EventWithMeta, PassengerWithMeta } from '../../types';
import { requestMovilproReservation, type ReservationReceipt, type ReservationRequest } from '../../data/movilpro';

export default function MovilproReservation({ event, passengers }: { event: EventWithMeta; passengers: PassengerWithMeta[] }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [passengerId, setPassengerId] = useState(''), [scheduledAt, setScheduledAt] = useState('');
  const [origin, setOrigin] = useState(''), [destination, setDestination] = useState(''), [notes, setNotes] = useState('');
  const [receipt, setReceipt] = useState<ReservationReceipt | null>(null);
  const pending = useRef<ReservationRequest | null>(null);
  const locked = busy || pending.current !== null;
  const close = () => { if (!busy) setOpen(false); };
  function selectPassenger(id: string) {
    setPassengerId(id);
    const passenger = passengers.find(row => row.id === id);
    setOrigin(passenger?.origin_address ?? ''); setDestination(passenger?.destination_address ?? passenger?.hotel?.address ?? '');
  }
  async function submit(eventSubmit: FormEvent) {
    eventSubmit.preventDefault();
    if (busy || receipt) return;
    setBusy(true); setError('');
    try {
      const request = pending.current ?? { externalId: crypto.randomUUID(), eventId: event.id, passengerId,
        scheduledAt: new Date(scheduledAt).toISOString(), origin, destination, notes: notes.trim() || null };
      pending.current = request;
      setReceipt(await requestMovilproReservation(request));
      pending.current = null;
    } catch (error) { setError(error instanceof Error ? error.message : 'No se confirmó la reserva.'); }
    finally { setBusy(false); }
  }
  function reset() {
    pending.current = null; setReceipt(null); setError(''); setPassengerId(''); setScheduledAt(''); setOrigin(''); setDestination(''); setNotes('');
  }
  return <>
    <Button variant="secondary" onClick={() => setOpen(true)} disabled={passengers.length === 0}>Reservar en MovilPro</Button>
    <Modal open={open} onClose={close} title={`Reserva de traslado · ${event.name}`}>
      {receipt ? <div className="space-y-3 p-4"><p role="status" className="font-semibold text-emerald-700 dark:text-emerald-300">{receipt.cancelled ? 'La reserva recibida está cancelada en MovilPro.' : receipt.dispatched ? 'La reserva recibida ya fue despachada por MovilPro.' : 'Reserva recibida por MovilPro. Pendiente de asignación por despacho.'}</p><p className="break-all text-sm">Referencia: {receipt.reservationId}</p><p className="text-sm">{receipt.duplicate ? 'Se recuperó la confirmación anterior sin crear otra reserva.' : 'La reserva se envió al proveedor de transporte.'}</p><Button onClick={reset}>Nueva reserva</Button></div> : <form onSubmit={submit} className="space-y-3 p-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">El evento y los datos del pasajero se verifican en el servidor. MovilPro recibe la reserva; despacho asigna móvil y conductor.</p>
        <Field label="Pasajero"><select required className={inputClass} disabled={locked} value={passengerId} onChange={e => selectPassenger(e.target.value)}><option value="">Seleccionar pasajero del evento</option>{passengers.map(passenger => <option key={passenger.id} value={passenger.id}>{passenger.full_name}</option>)}</select></Field>
        <Field label="Fecha y hora de recogida (hora local del dispositivo)"><input required type="datetime-local" className={inputClass} disabled={locked} value={scheduledAt} onChange={e => setScheduledAt(e.target.value)} /></Field>
        <Field label="Origen"><input required maxLength={500} className={inputClass} disabled={locked} value={origin} onChange={e => setOrigin(e.target.value)} /></Field>
        <Field label="Destino"><input required maxLength={500} className={inputClass} disabled={locked} value={destination} onChange={e => setDestination(e.target.value)} /></Field>
        <Field label="Observaciones del traslado"><textarea maxLength={2000} className={inputClass} disabled={locked} value={notes} onChange={e => setNotes(e.target.value)} /></Field>
        {pending.current && <p className="break-all text-sm text-amber-800 dark:text-amber-200">Solicitud pendiente de confirmación. Se conservan sus datos y su identificador para reintentar sin duplicar. No cierres ni recargues esta página hasta obtener respuesta. Referencia de solicitud: {pending.current.externalId}</p>}
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        <Button type="submit" disabled={busy}>{busy ? 'Enviando...' : pending.current ? 'Reintentar misma solicitud' : 'Enviar reserva a MovilPro'}</Button>
      </form>}
    </Modal>
  </>;
}
