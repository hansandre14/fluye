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






























-- Fluye. Estructura para MySQL 8.0.
-- Abre este archivo en MySQL Workbench y ejecútalo en la conexión de Fluye.
-- Las tablas existentes y sus registros se conservan.
-- Para preparar el usuario de conexión en un servidor nuevo, usa preparar-mysql.sql.

CREATE DATABASE IF NOT EXISTS fluye CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE fluye;

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY, name VARCHAR(80) NOT NULL,
  email VARCHAR(254) COLLATE utf8mb4_bin NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('user','admin') NOT NULL DEFAULT 'user',
  status ENUM('active','suspended') NOT NULL DEFAULT 'active',
  created_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) PRIMARY KEY, user_id CHAR(36) NOT NULL,
  expires_at BIGINT NOT NULL, INDEX sessions_expiry (expires_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_key CHAR(64) PRIMARY KEY, failures INT NOT NULL,
  window_started BIGINT NOT NULL, blocked_until BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS movements (
  version INT UNSIGNED NOT NULL DEFAULT 1,
  last_mutation CHAR(36) NULL,
  capture_source ENUM('unknown','manual','voice','ocr') NOT NULL DEFAULT 'unknown',
  id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,
  account ENUM('personal','profesional') NOT NULL,
  kind ENUM('gasto','ingreso') NOT NULL,
  amount INT NOT NULL CHECK (amount BETWEEN 1 AND 999999999),
  concept VARCHAR(80) NOT NULL, category VARCHAR(80) NOT NULL, date DATE NOT NULL,
  note VARCHAR(400) NOT NULL DEFAULT '', created_at BIGINT NOT NULL, deleted_at BIGINT,
  INDEX movements_user_account_date (user_id, account, date DESC, created_at DESC),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS daily_limits (
  user_id CHAR(36) NOT NULL, account ENUM('personal','profesional') NOT NULL,
  amount INT NOT NULL CHECK (amount BETWEEN 1 AND 999999999),
  PRIMARY KEY (user_id, account),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_resets (
  user_id CHAR(36) PRIMARY KEY, token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at BIGINT NOT NULL, INDEX password_resets_expiry (expires_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS request_limits (
  request_key CHAR(64) PRIMARY KEY, attempts INT NOT NULL, expires_at BIGINT NOT NULL,
  INDEX request_limits_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SELECT DATABASE() AS esquema, VERSION() AS version_mysql;
SHOW TABLES;


CREATE TABLE IF NOT EXISTS category_budgets (
  user_id CHAR(36) NOT NULL,
  account ENUM('personal','profesional') NOT NULL,
  period CHAR(7) NOT NULL,
  category VARCHAR(80) NOT NULL,
  amount INT NOT NULL CHECK (amount BETWEEN 1 AND 999999999),
  PRIMARY KEY (user_id, account, period, category),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_profiles (
 user_id CHAR(36) PRIMARY KEY,
 first_name VARCHAR(80) NOT NULL,
 last_name VARCHAR(80) NOT NULL DEFAULT '',
 phone VARCHAR(30) NOT NULL DEFAULT '',
 photo MEDIUMTEXT NULL,
 theme ENUM('light','dark') NOT NULL DEFAULT 'light',
 locale ENUM('es','qu') NOT NULL DEFAULT 'es',
 budget_alerts BOOLEAN NOT NULL DEFAULT TRUE,
 updated_at BIGINT NOT NULL,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id CHAR(36) PRIMARY KEY,
  admin_id CHAR(36) NOT NULL,
  admin_email VARCHAR(254) NOT NULL,
  action VARCHAR(60) NOT NULL,
  target_email VARCHAR(254) NOT NULL DEFAULT '',
  detail VARCHAR(255) NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  INDEX audit_created (created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_service_checks (
 service VARCHAR(30) PRIMARY KEY,
 config_hash CHAR(64) NOT NULL,
 state ENUM('ok','error') NOT NULL,
 checked_at BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_recovery_codes (
 user_id CHAR(36) PRIMARY KEY,
 challenge_hash CHAR(64) NOT NULL UNIQUE,
 code_hash CHAR(64) NOT NULL,
 attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
 expires_at BIGINT NOT NULL,
 INDEX recovery_code_expiry (expires_at),
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE IF NOT EXISTS email_verifications (
 user_id CHAR(36) PRIMARY KEY, challenge_hash CHAR(64) NOT NULL,
 code_hash CHAR(64) NOT NULL, attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
 expires_at BIGINT NOT NULL, INDEX verification_expiry (expires_at),
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS google_identities (
 subject VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 user_id CHAR(36) NOT NULL UNIQUE, linked_at BIGINT NOT NULL,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mail_delivery_jobs (
 id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL,
 kind ENUM('recovery','verification') NOT NULL,
 payload_cipher TEXT NOT NULL, state ENUM('pending','processing','accepted','failed','canceled') NOT NULL DEFAULT 'pending',
 attempts TINYINT UNSIGNED NOT NULL DEFAULT 0, available_at BIGINT NOT NULL,
 locked_until BIGINT NOT NULL DEFAULT 0, error_code VARCHAR(80) NOT NULL DEFAULT '',
 created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
 INDEX mail_jobs_due (state,available_at),
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
