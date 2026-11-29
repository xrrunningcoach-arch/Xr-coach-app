# V19: organización de la experiencia del atleta

Se ordenó la navegación y se hizo más visible el perfil, empezando por las pantallas que el atleta consulta con mayor frecuencia.

## Cambios

- La navegación principal prioriza **Hoy**, **Calendario**, **Chat** y **Mi perfil**. **Quedadas** y **Dispositivos y apps** siguen disponibles en **Más**.
- En **Mi perfil**, Estadísticas, Objetivos, Zonas de FC y Bienestar diario ahora tienen accesos visibles. Test y marcas y Anamnesis quedan en un selector de apartados secundarios.
- La selección del apartado del perfil se conserva en el dispositivo.
- En la semana actual del calendario, los días pasados se pliegan en un resumen; hoy y los próximos días quedan a la vista. Las semanas anteriores siguen completas.
- La vista mensual abre con el día actual seleccionado y permite consultar las sesiones de cada día.
- En **Hoy** se añadió un resumen compacto del último bienestar sincronizado, con acceso al historial del perfil.
- La estructura acordada está documentada en `docs/ESTRUCTURA_EXPERIENCIA_ATLETA.md`.

## Publicación

- No hay migraciones de base de datos nuevas.
- No se modificaron Edge Functions ni variables de Supabase.
- Publica esta carpeta en GitHub para que Vercel despliegue V19.
- Esta entrega no incluye todavía la reorganización del panel del entrenador.
