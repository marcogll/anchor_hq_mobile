# AnchorOS · Mi agenda

Aplicación de colaboradoras para consultar sus citas. Interfaz React y aplicación móvil Tauri/Rust, con iOS como primer destino.

## Desarrollo

1. Ejecuta `npm ci` y copia `.env.example` a `.env.local`.
2. Configura la URL y la clave **publicable** del Supabase de AnchorOS.
3. Aplica `backend/colaboradoras.sql` luego `backend/appointment-updates.sql` `backend/agenda-details.sql` `backend/calendar-blocks.sql` `backend/team-calendar.sql` y por último `backend/schedule-blocks.sql` en el entorno de pruebas de AnchorOS, después de sus migraciones. Las funciones requieren un perfil activo, una membresía activa y un registro activo de staff. La agenda solo devuelve citas asignadas a ese perfil, usando la fecha local de la organización.
4. Ejecuta `npm run dev`. Usa una cuenta de colaboradora existente con correo y contraseña. La recuperación usa el enlace web de AnchorOS, que debe estar permitido en la configuración de Auth.
5. Ejecuta `npm run build` para verificar TypeScript y compilar la interfaz.

## iPhone y Android

Con Rust y Xcode completo en macOS, ejecuta `npm run tauri -- ios init` para generar el proyecto iOS. Configura la firma para el identificador `mx.anchor23.colaboradoras` y usa `npm run tauri -- ios build --open` para abrir el proyecto de distribución. Para el piloto usa un iPhone real con una cuenta de pruebas.

Para Android, instala el SDK y NDK y ejecuta `npm run tauri -- android init`. Configura la firma de Android y compila con `npm run tauri -- android build --apk`.

La agenda y la bandeja de avisos se actualizan al volver a la app y periódicamente mientras están visibles. La bandeja registra nuevas asignaciones, bajas de la agenda, reprogramaciones y cambios de estado, servicio o sucursal a partir de la instalación de la segunda migración. Tocar un aviso consulta la cita vigente con los permisos de la sesión. Queda pendiente el push nativo con APNs y FCM, incluido el registro y la desvinculación de dispositivos, y la apertura de la cita al tocar el aviso.

Dueños, admins y managers con membresía activa pueden abrir **Equipo** aunque no tengan agenda personal. La vista diaria presenta columnas para las colaboradoras activas, incluso en días sin citas y permite filtrar por sucursal cuando hay citas en varias. Las agendas personal y de equipo muestran los bloqueos registrados en Aperture. La consulta comprueba el permiso por organización en la base de datos.
