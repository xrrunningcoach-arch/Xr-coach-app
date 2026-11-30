# V22: notificaciones útiles para atleta y entrenador

## Qué incorpora

- Preferencias separadas según el rol: cada atleta y entrenador decide qué notificaciones push recibir.
- Panel de preferencias disponible en la cuenta del atleta y también en la página principal del entrenador.
- Notificaciones de mensajes, entrenamientos planificados/modificados, revisiones, feedback, actividad sincronizada, bienestar, errores de sincronización, citas y comunidad.
- Avisos al entrenador cuando el atleta completa u omite una sesión, sincroniza una actividad, actualiza el bienestar o cambia objetivos, pruebas y marcas.
- Recordatorios horarios de entrenamientos, bienestar diario pendiente y objetivos próximos. Los avisos repetidos se deduplican por usuario, dispositivo y evento/fecha.
- La sincronización automática de Intervals.icu genera aviso al atleta y entrenador cuando una actividad queda vinculada a una sesión. Los fallos de sincronización también se notifican.
- Mensajes de configuración VAPID más claros: clave pública en Vercel; claves VAPID del servidor en secretos de Supabase. Nunca se muestra ni se pide la clave privada al usuario de la app.

## Publicación

1. En Supabase SQL Editor, ejecuta `supabase/migrations/0025_preferencias_tipo_notificacion.sql`.
2. Sustituye en GitHub los archivos de la versión anterior por el contenido de esta V22. Vercel desplegará el frontend.
3. Desde PowerShell abierto en la carpeta V22, publica las funciones actualizadas:

   ```powershell
   npx supabase link --project-ref TU_PROJECT_REF
   npx supabase functions deploy send-push
   npx supabase functions deploy send-training-reminders
   npx supabase functions deploy intervals-sync
   npx supabase functions deploy intervals-webhook
   ```

   Si la carpeta ya está enlazada al proyecto correcto, se puede omitir `supabase link`.

4. Comprueba que los secretos `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT` siguen configurados en Supabase, y que `VITE_VAPID_PUBLIC_KEY` está configurada en Vercel para Production y Preview. Si se modifica esta última, hay que volver a desplegar el frontend.
5. Confirma que el cron `xr-training-push-hourly` está activo para los recordatorios diarios. Revisa [docs/NOTIFICACIONES_MOVIL.md](docs/NOTIFICACIONES_MOVIL.md) para activación móvil y detalles.

## Migraciones

Esta versión añade solo la migración 0025. Las migraciones 0016, 0017, 0018 y 0024 son requisitos de versiones anteriores; ejecútalas únicamente si aún no se han aplicado.
