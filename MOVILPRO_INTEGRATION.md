# Reservas de transporte en MovilPro

Esta entrega agrega el botón **Reservar en MovilPro** en Transporte para usuarios con permiso de gestionar pasajeros y un evento seleccionado. Reutiliza pasajero y direcciones; la hora de recogida es explícita y usa la zona del dispositivo. MovilPro recibe una reserva pendiente y responde con referencia, sin asignar conductor o móvil ni iniciar un viaje.

## Activación pendiente

Por defecto, `VITE_MOVILPRO_ENABLED=false`: el sitio conserva su funcionamiento anterior. No habilitar el botón publicado hasta que exista la función y esté probada la conexión con una URL HTTPS estable de MovilPro. No se cambió la base ni las políticas RLS de Meetix.

Desplegar la nueva función `supabase/functions/movilpro-reservations` con verificación JWT habilitada. Usa la sesión validada con `getUser`, el rol actual y consultas sujetas a RLS para verificar agencia, evento y pasajero. Sólo Director General, Director de Eventos y Planificador pueden enviar; Guía/Coordinador no. No usa service role ni privilegios del navegador.

En los secretos de la función configurar `MOVILPRO_CONNECTIONS`: objeto JSON indexado por ID de agencia de Meetix; cada entrada contiene `url` HTTPS de MovilPro y `token` privado generado en MovilPro para esa agencia/cliente. No colocar este secreto en variables `VITE_`, código, chat o repositorios. `MEETIX_ALLOWED_ORIGINS` es una lista separada por comas, por defecto `https://meetixapp.pages.dev`. Se rechazan redirecciones de la petición al proveedor y destinos configurados con credenciales embebidas.

Después de una prueba de recepción, aislamiento y reintentos con datos ficticios, habilitar `VITE_MOVILPRO_ENABLED=true` y publicar la compilación. No se requieren migraciones Supabase para esta función.

## Reintentos y límites

El formulario mantiene el mismo UUID y payload después de un error. La confirmación interrumpida puede corresponder a una reserva ya recibida: usar **Reintentar misma solicitud**. Se bloquea editar la solicitud mientras no esté confirmada. El servidor devuelve la referencia anterior sin crear otra reserva. Cambiar el contenido del mismo UUID devuelve conflicto y requiere coordinar con despacho.

No cerrar, recargar ni navegar a otro evento mientras se espera confirmación. El borrador no se persiste en almacenamiento del navegador; la referencia de solicitud permite consultar a despacho si se pierde la pantalla. Una reserva nueva con otro UUID puede ser otro traslado válido. No se sincronizan cambios posteriores, cancelaciones ni viajes completos de vuelta a Meetix en esta entrega.

## Pruebas

```sh
npm run typecheck
npm run build
node --test scripts/movilpro.test.mjs
deno check --lock=supabase/functions/movilpro-reservations/deno.lock supabase/functions/movilpro-reservations/index.ts
```

Las 18 pruebas cubren metadatos confiables, roles, pertenencia, falsificación de campos, zona horaria, origen de navegador, configuración de conexión y respuesta del proveedor. El código del handler se prueba también desde MovilPro con la API real aislada, Socket.IO y el formulario real a 390 px: un corte después de crear la reserva y un reintento dejan una sola reserva. La identidad y base de Meetix se simulan mediante fixtures en esa prueba; falta la validación contra el proyecto Supabase real.

Los cambios están preparados para revisión; no se tocaron otros flujos del cliente ni se publicaron datos reales.
