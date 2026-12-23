# Fluye · Control Financiero Personal y Profesional

Aplicación web desarrollada bajo las especificaciones del curso de **Interacción Humano-Computador (IHC)**:
- **Astro v6** (`^6.0.0`, SSR con `@astrojs/node`)
- **Tailwind CSS v4** (`^4.1.0`, motor `@tailwindcss/vite`)
- **Node.js v24** (`>=24.0.0`)
- **MySQL 8** (`mysql2/promise`)

---

## Estructura limpia del proyecto

```text
fluye/
├── data/
│   └── respaldo-fluye.json     # Respaldo automático portable de cuentas y movimientos
├── docs/
│   ├── esquema-fluye.sql       # Esquema DDL único de las 7 tablas MySQL
│   └── respaldo-fluye.sql      # Script SQL autogenerado con estructura + datos reales
├── scripts/
│   └── verify.mjs              # Suite de pruebas integrales de extremo a extremo
├── src/
│   ├── components/             # Componentes Astro reutilizables (Brand, FinanceNotice, MovementDialog)
│   ├── layouts/                # Layouts base y de finanzas (con temas Personal / Profesional)
│   ├── lib/                    # Reglas de negocio, formatos de moneda (S/) y fechas
│   ├── pages/                  # Rutas SSR y endpoints API (/api/auth/*, /api/movimientos/*, /api/preferencias)
│   ├── scripts/                # Interactividad del cliente (auth.js, finance.js, recovery.js)
│   ├── server/                 # Capa de servidor (database.js, auth.js, movements.js, passwords.js)
│   ├── styles/                 # Hojas de estilo globales (Tailwind v4) y de finanzas
│   └── middleware.js           # Middleware SSR de cabeceras de seguridad y sesión
├── .env.example                # Plantilla de variables de entorno
├── astro.config.mjs            # Configuración de Astro v6 + Tailwind CSS v4
└── package.json                # Dependencias y scripts principales
```

---

## Ejecución rápida (compatible entre compañeros sin tocar configuración)

El módulo [`src/server/database.js`](./src/server/database.js) detecta automáticamente la configuración local de MySQL al iniciar:
- **PC 1**: `127.0.0.1:3307` (`user: root`, `password: 74042894`)
- **PC 2**: `127.0.0.1:3306` (`user: root`, `password: mysqlhc`)

1. Instalar dependencias (solo la primera vez):
   ```bash
   npm install
   ```
2. Iniciar el servidor de desarrollo:
   ```bash
   npm run dev
   ```
3. Abrir en el navegador: `http://127.0.0.1:3001`

## Actividad práctica 17 · Español y quechua

Selector de idioma en el encabezado, diccionarios JSON, traducción sin recargar y formatos regionales peruanos. Consulta [la implementación y evidencias](docs/ACTIVIDAD-17.md). Verifica diccionarios con `npm run verify:i18n`.

## Actividad práctica 18 · Diseño inclusivo

Modo Alto contraste persistente, navegación por teclado y depuración visual. [Matriz de inclusión, auditoría y guía de comprobación](docs/ACTIVIDAD-18.md).

## Primera versión PWA

Aplicación instalable con pantalla pública sin conexión. Compilar con `npm run build`, iniciar con `npm start` y abrir `http://127.0.0.1:3001/`. La lógica financiera requiere servidor y MySQL. El service worker se habilita solo en producción. Guía: [PWA v1](docs/PWA-V1.html).

## Modo sin conexión (Fluye Lite)

Inicia sesión con conexión y pulsa **Actualizar copia sin conexión**. Después abre **Modo sin conexión** para consultar saldos, hasta 300 movimientos por cuenta y presupuestos, o registrar movimientos nuevos pendientes. La copia se guarda en IndexedDB por usuario; es accesible en ese navegador, por lo que no debe prepararse en equipos compartidos. La sincronización verifica la sesión original y conserva un UUID para evitar duplicados. No se permite iniciar sesión, editar, eliminar ni exportar sin servidor. Los pendientes no alteran los saldos descargados hasta sincronizar. El navegador debe mantener su almacenamiento local.

Antes de cerrar sesión se deben sincronizar los pendientes; al salir se elimina la copia local de ese usuario. Las antiguas colas sin identificador de usuario no se sincronizan automáticamente para no atribuirlas a otra cuenta. Se mantienen intactas en el almacenamiento anterior.


### Correo y acceso con Google

El acceso con correo y contraseña utiliza las cuentas registradas en Fluye. Para recuperar la contraseña, configura en el `.env` privado del servidor:

```dotenv
FLUYE_PUBLIC_ORIGIN=http://127.0.0.1:3001
FLUYE_SMTP_HOST=smtp.gmail.com
FLUYE_SMTP_PORT=465
FLUYE_SMTP_USER=hperezsequeiros@gmail.com
FLUYE_SMTP_PASSWORD=CONTRASENA_DE_APLICACION_DE_GMAIL
FLUYE_SMTP_FROM=Fluye <hperezsequeiros@gmail.com>
GOOGLE_CLIENT_ID=CLIENT_ID_DEL_PROYECTO_GOOGLE
```

Gmail requiere verificación en dos pasos y una contraseña de aplicación; no uses la contraseña habitual. El código de recuperación de seis dígitos llega únicamente al correo, vence en 10 minutos, admite hasta 5 intentos y sirve una sola vez. Tras verificarlo, la contraseña se cambia en la misma página con un permiso privado de 5 minutos. Nunca publiques `.env`. Al publicar Fluye, cambia `FLUYE_PUBLIC_ORIGIN` por su URL HTTPS accesible para los usuarios.

Quien administra Google Cloud debe editar el cliente OAuth de tipo Aplicación web y añadir, en Orígenes de JavaScript autorizados, `http://localhost:3001` y `http://127.0.0.1:3001` (sin rutas). Copia su Client ID en `GOOGLE_CLIENT_ID`. Si la aplicación está en pruebas, añade las cuentas autorizadas como usuarios de prueba. Reinicia el servidor después de modificar `.env`; para producción vuelve a compilar. El servidor verifica el token y su audiencia antes de crear una sesión. El Client Secret no se necesita para este flujo de popup.


### Correo HTTPS y publicación temporal

Railway Hobby requiere correo por API HTTPS. Fluye admite Brevo para recuperación y resúmenes; SMTP continúa disponible para desarrollo local. La guía de configuración está en [CORREO-HTTPS.md](docs/CORREO-HTTPS.md) y el despliegue en [PUBLICACION.md](docs/PUBLICACION.md). Ejecuta `npm run verify:mail` para comprobar la integración sin envíos reales.

Los respaldos de cuentas y movimientos son privados. No se versionan `data/` ni `docs/respaldo-fluye.sql`; usa un canal privado para trasladarlos entre equipos.


### Recuperación con código de seis dígitos

La pantalla `/recuperar` reúne correo, verificación y nueva contraseña. Reenviar tiene una espera mínima de 60 segundos e invalida el código anterior. La comprobación se realiza en el servidor; los códigos no se guardan en claro ni se devuelven en JSON. Se requieren el mismo navegador y el correo original. Los permisos de cambio viajan en cookies HttpOnly y no en enlaces o almacenamiento JavaScript. Cambiar la contraseña revoca sesiones y conserva el rol y el estado de la cuenta. Las tablas nuevas se crean al iniciar el servidor; no se requiere importar datos ni borrar usuarios.

La prueba integral incluye 20 recuperaciones independientes desde una IP compartida y cuentas con distintos roles. Para comprobar además la interfaz en Edge, establece `FLUYE_BROWSER_RECOVERY=1` y ejecuta `npm run verify` (usa solo el SMTP y la base de QA).





























# FLUYE - LAPTOP DE EVALUACION CON XAMPP / MARIADB
# Guardar este archivo como .env junto a package.json.
# Solo configuracion local: no contiene secretos de Railway.

NODE_ENV=development
HOST=127.0.0.1
PORT=3001
FLUYE_PUBLIC_ORIGIN=http://localhost:3001
FLUYE_TRUST_PROXY=0

# BASE DE DATOS DE XAMPP
# Confirmar el puerto en el panel de XAMPP.
FLUYE_MYSQL_HOST=127.0.0.1
FLUYE_MYSQL_PORT=3306
FLUYE_MYSQL_USER=root
# Dejar vacio SOLO si root no tiene contrasena en esa laptop.
# Si contiene # o espacios, escribir la contrasena entre comillas dobles.
FLUYE_MYSQL_PASSWORD=
FLUYE_MYSQL_DATABASE=fluye
FLUYE_SKIP_DEMO_IMPORT=1

# GOOGLE: identificador publico del proyecto, no es una clave secreta.
# Google Cloud debe permitir http://localhost:3001.
GOOGLE_CLIENT_ID=653170645702-d2ou1q4mlh35t2ffe5o54v5pjq26onhc.apps.googleusercontent.com

# CORREOS: COMPLETAR SOLO SI SE EVALUARAN VERIFICACION Y RECUPERACION.
# La clave de Brevo se agrega en privado; no esta incluida.
FLUYE_MAIL_PROVIDER=brevo
BREVO_API_KEY=
FLUYE_MAIL_FROM=hperezsequeiros@gmail.com
FLUYE_MAIL_NAME=Fluye

# No subir este .env a GitHub.
