# Notificaciones push de XR Running Coach

La configuración completa y los comandos de publicación están en [NOTIFICACIONES_MOVIL.md](NOTIFICACIONES_MOVIL.md) y [V22_CAMBIOS.md](../V22_CAMBIOS.md).

El horario se interpreta con la zona horaria local guardada en cada suscripción. La tarea `xr-training-push-hourly` debe invocar `send-training-reminders` una vez por hora; la función solo envía los avisos que coinciden con la hora elegida por cada cuenta y evita duplicados.

Los recordatorios de entrenamiento requieren un plan activo y una sesión pendiente para ese día. El recordatorio de bienestar solo se envía a atletas que todavía no tienen un registro de Intervals.icu en esa fecha. Los avisos de objetivos se envían siete días y un día antes de carreras, hitos, pruebas o marcas con fecha. Los recordatorios de quedada se envían el día anterior a las personas apuntadas.

Cada usuario puede activar o desactivar categorías desde sus ajustes. Los cambios se guardan en sus suscripciones push. La opción de ocultar el contenido sustituye el texto del aviso por una notificación genérica.
