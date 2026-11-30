# V21: revisión y navegación del entrenador

## Qué cambia

- Al abrir un atleta, se entra directamente en **Calendario**.
- Las secciones del atleta quedan ordenadas para móvil en dos columnas: **Calendario**, **Plan y sesiones**, **Chat**, **Bienestar diario**, **Zonas de FC** y **Perfil**.
- **Plan y sesiones** tiene su propia pestaña; ya no está escondido dentro del selector del calendario.
- Desde **Entrenamientos pendientes de revisión**, el botón abre el atleta en la semana y en la sesión exacta que debe revisar.
- La sesión incluye **Marcar como revisado**. Esta acción la quita de pendientes y no exige una puntuación. La valoración sigue disponible como opción independiente.
- Se aumentó el área táctil de los controles de revisión y de edición para facilitar su uso en pantallas pequeñas; la semana del calendario se apila verticalmente en móvil.
- Corrección incluida: **Plan y sesiones** recibe ahora las actividades importadas de Intervals.icu que necesita cada fila, evitando el error de JavaScript que dejaba esa pestaña en blanco.

## Publicación

1. Si aún no lo has hecho, ejecuta `supabase/migrations/0024_revision_entrenador.sql` en el SQL Editor del proyecto Supabase.
2. Sustituye los archivos V21 de GitHub por este paquete corregido y deja que Vercel publique el frontend.
3. No hace falta volver a desplegar Edge Functions para estos cambios.

La migración crea la tabla de marcas de revisión con acceso limitado al entrenador asignado al atleta. No modifica ni elimina las valoraciones existentes.
