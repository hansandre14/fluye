# Publicación de Fluye

## Antes de publicar

Usa un servidor Node.js 24 y MySQL 8 persistente. No publiques `.env`, respaldos JSON/SQL ni contraseñas. El Dockerfile excluye esos archivos. El modo producción no importa respaldos ni crea cuentas de demostración. Los respaldos automáticos en disco están desactivados en producción: configura respaldos en tu proveedor MySQL.

Las cuentas existentes no se eliminan al actualizar. Si migras tu base local, cambia las contraseñas de las cuentas de demostración y del administrador antiguo antes de permitir acceso público. Conserva una copia privada antes de migrar.

## Railway

1. Conecta el repositorio y crea un servicio MySQL 8.
2. Configura las variables privadas del servicio de Fluye: `NODE_ENV=production`, `HOST=0.0.0.0`, `FLUYE_MYSQL_HOST`, `FLUYE_MYSQL_PORT`, `FLUYE_MYSQL_USER`, `FLUYE_MYSQL_PASSWORD`, `FLUYE_MYSQL_DATABASE`. Usa la red privada para MySQL.
3. Genera un dominio HTTPS y define `FLUYE_PUBLIC_ORIGIN=https://TU-DOMINIO`. Debe estar disponible durante la compilación y la ejecución. Si usas Docker, pásala como argumento de compilación `FLUYE_PUBLIC_ORIGIN` y como variable del servicio. El puerto lo proporciona el alojamiento.
4. Define `GOOGLE_CLIENT_ID`. Para correo en Railway Hobby usa Brevo por HTTPS: `FLUYE_MAIL_PROVIDER=brevo`, `BREVO_API_KEY`, `FLUYE_MAIL_FROM` y `FLUYE_MAIL_NAME=Fluye`. Verifica el remitente en Brevo. Hobby no admite SMTP saliente; Gmail SMTP queda para desarrollo local o un alojamiento compatible. No compartas claves por Git. Consulta `docs/CORREO-HTTPS.md`.
5. Compila con `npm run build` e inicia con `npm start`, o utiliza el Dockerfile. Vuelve a desplegar después de definir el dominio para que Astro acepte su origen.
6. Registra tu cuenta con una contraseña propia. En la terminal privada del servidor ejecuta `node scripts/promote-admin.mjs TU-CORREO` para asignarle el rol administrador. No existe una contraseña administrativa por defecto.
7. En Google Cloud añade el dominio HTTPS exacto a los orígenes JavaScript autorizados del mismo Client ID. Conserva localhost:3001 para desarrollo. No añadas rutas como /login.
8. Prueba login, recuperación por correo, exportación, resumen por correo, instalación Android/iPhone, actualización PWA, registro sin conexión y sincronización. La voz y el acceso con Google necesitan servicios de red y permisos del navegador.

El hosting puede cobrar por servidor, MySQL y almacenamiento. Comprueba sus condiciones y elimina los servicios cuando termine la presentación si la publicación será temporal.

## Google en tu computadora

Los orígenes `http://localhost:3001` y `http://127.0.0.1:3001` ya aparecen en la captura de Google Cloud. También necesitas copiar el ID de cliente (termina en `.apps.googleusercontent.com`) a `GOOGLE_CLIENT_ID` en el `.env` de ESTA computadora. El Client Secret no se utiliza en este flujo. Reinicia el servidor tras cambiarlo. Un túnel con una dirección nueva exige añadir ese nuevo origen en Google Cloud.
