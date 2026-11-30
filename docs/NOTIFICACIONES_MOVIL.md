# Notificaciones push en móvil

## Configuración de VAPID (solo una vez)

La empresa administra las claves VAPID. La clave pública puede estar en el frontend; la privada debe guardarse únicamente como secreto en Supabase.

1. Si todavía no existen, genera un par de claves desde PowerShell con `npx web-push generate-vapid-keys`. No publiques ni compartas la clave privada.
2. En Vercel → **Settings → Environment Variables**, configura `VITE_VAPID_PUBLIC_KEY` con la clave pública para **Production** y **Preview**. Guarda y vuelve a desplegar el frontend.
3. En Supabase → **Edge Functions → Secrets**, configura `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT`. El subject debe ser un contacto verificable, por ejemplo `mailto:soporte@tu-dominio.com`.
4. En Supabase → **SQL Editor**, ejecuta por orden las migraciones que no estén aplicadas: `0016_notificaciones_push.sql`, `0017_recordatorios_entrenamiento_push.sql`, `0018_preferencias_notificaciones.sql`, `0024_revision_entrenador.sql` y `0025_preferencias_tipo_notificacion.sql`. No vuelvas a ejecutar migraciones ya aplicadas salvo que sean idempotentes y sepas que corresponde.
5. Desde la carpeta de esta versión, inicia sesión y enlaza el CLI con el proyecto Supabase correcto. Publica estas funciones:

   ```powershell
   npx supabase login
   npx supabase link --project-ref TU_PROJECT_REF
   npx supabase functions deploy send-push
   npx supabase functions deploy send-training-reminders
   npx supabase functions deploy intervals-sync
   npx supabase functions deploy intervals-webhook
   ```

6. Publica el frontend de esta versión en GitHub/Vercel. Los recordatorios horarios dependen del cron `xr-training-push-hourly`; si ya está activo, no hace falta crearlo de nuevo.

## Activarlo en cada dispositivo

- **Android:** abre XR en Chrome, inicia sesión, abre Cuenta y ajustes, activa las notificaciones y concede permiso.
- **iPhone/iPad:** en Safari, pulsa **Compartir → Añadir a pantalla de inicio**; abre la app instalada, inicia sesión y activa las notificaciones desde Cuenta y ajustes. Web Push en iOS requiere iOS/iPadOS 16.4 o posterior y la app añadida a la pantalla de inicio.

Cada entrenador y atleta activa las notificaciones en su propio dispositivo. El entrenador tiene además un panel en su página principal para elegir los avisos que quiere recibir. Las preferencias se sincronizan entre los dispositivos de la misma cuenta.

## Tipos de aviso

El atleta puede controlar avisos de entrenamientos nuevos o modificados, recordatorio diario, actividad sincronizada, revisión o comentario del entrenador, mensajes, citas/quedadas, bienestar pendiente, errores de sincronización, objetivos y novedades de comunidad.

El entrenador puede controlar avisos de entrenamientos completados u omitidos, revisiones pendientes, actividades sincronizadas, mensajes, bienestar actualizado, errores de sincronización, objetivos modificados por el atleta, citas/quedadas y novedades de comunidad.

Los recordatorios de entrenamiento, bienestar, objetivos y quedadas se deduplican por fecha/dispositivo. El aviso de actividad sincronizada solo se envía cuando XR ha podido asociar esa actividad a una sesión planificada.

## Seguridad

La clave privada VAPID solo se guarda en los secretos de Supabase. La clave pública del frontend no es secreta. No pegues claves privadas en GitHub, Vercel ni en esta conversación.
