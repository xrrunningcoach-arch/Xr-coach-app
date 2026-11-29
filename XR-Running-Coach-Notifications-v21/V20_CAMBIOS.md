# V20: actividades múltiples por entrenamiento y sincronización manual

## Cambios

- Un entrenamiento planificado puede reunir varias actividades de Intervals.icu, por ejemplo calentamiento, bloque principal y vuelta a la calma.
- XR suma distancia y duración de las actividades vinculadas; calcula la FC media ponderada por duración y conserva la FC máxima.
- El atleta puede cambiar el orden de las actividades con los botones de subir y bajar, o quitarlas del entrenamiento. Quitarlas solo las desvincula de la sesión: no borra la actividad de Intervals.icu.
- Las actividades de hoy que queden sin vincular se pueden asociar manualmente a uno de los entrenamientos planificados para hoy.
- El entrenador puede abrir las gráficas y parciales de todas las actividades asociadas a la sesión.
- El botón de sincronización de **Hoy** fuerza una consulta a Intervals.icu aunque la sincronización automática haya revisado la cuenta en la última hora.
- Los datos se siguen actualizando al volver a **Hoy**, mediante los webhooks y la comprobación automática horaria.

## Pasos de publicación

1. Ejecuta `supabase/migrations/0023_intervalos_multi_actividad_por_sesion.sql` en el SQL Editor de Supabase.
2. Publica esta carpeta en GitHub para que Vercel despliegue la nueva interfaz.
3. Desde PowerShell abierto en la carpeta V20, vincula el proyecto Supabase si hace falta y ejecuta `npx supabase functions deploy intervals-sync`.
4. En **Hoy**, pulsa **Buscar actividades nuevas**. Si hay más de un entrenamiento para hoy, elige dónde vincular cada actividad que haya quedado sin asignar.

La migración permite varias actividades por sesión y habilita al atleta a cambiar su orden o desvincularlas con controles protegidos por RLS. No borra las actividades originales.
