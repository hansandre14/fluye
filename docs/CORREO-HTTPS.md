# Correo HTTPS para Fluye

La recuperación de contraseña y los resúmenes financieros usan el mismo proveedor. En Railway Hobby configura Brevo por HTTPS (puerto 443). No se necesita instalar un paquete adicional ni contratar un plan de hosting para preparar la integración.

## Configurar Brevo

1. Crea una cuenta en https://www.brevo.com/ y completa su verificación. La habilitación de correo transaccional depende del proveedor.
2. En Remitentes añade `hperezsequeiros@gmail.com` con nombre `Fluye` y confirma el correo de verificación. Necesitas acceso a esa bandeja; Fluye no hace esta verificación por ti.
3. En SMTP y API crea una **clave API**, no una clave SMTP. Guárdala solo en el `.env` local o en las variables privadas del alojamiento. No la pegues en el chat, código ni GitHub.
4. Define:

```dotenv
FLUYE_MAIL_PROVIDER=brevo
BREVO_API_KEY=REEMPLAZAR_SOLO_EN_EL_ENTORNO_PRIVADO
FLUYE_MAIL_FROM=hperezsequeiros@gmail.com
FLUYE_MAIL_NAME=Fluye
FLUYE_PUBLIC_ORIGIN=https://TU-DIRECCION-PUBLICA
```

Para pruebas locales usa `FLUYE_PUBLIC_ORIGIN=http://localhost:3001`. Ese enlace solo funciona en tu computadora; para abrir una recuperación desde el celular necesitas la dirección pública HTTPS real. Reinicia el servidor tras cambiar variables.

5. En Administración > Estado de los servicios > Comprobar correo, confirma la acción. Para HTTPS se comprueban la clave y el remitente activo, sin enviar mensajes. Para SMTP se verifican conexión y autenticación. Ninguna comprobación garantiza entrega final ni que la cuenta no tenga cuotas u otras restricciones.
6. Solicita recuperar la contraseña de tu propia cuenta registrada. Comprueba la llegada a Recibidos o Spam y introduce el código de seis dígitos en la misma página de Fluye: vence en 10 minutos, permite 5 intentos y sirve una sola vez. Luego tienes 5 minutos para crear la nueva contraseña. Reenviar invalida el código y cualquier permiso anterior. Prueba también el resumen desde Configuración. El código está vinculado a la cuenta y al navegador que lo solicitó; nunca se valida solo en el cliente.

Brevo puede sustituir direcciones gratuitas como Gmail por una dirección compatible propia. No se promete que todos los destinatarios acepten el mensaje. Para uso permanente es preferible verificar un dominio propio con DKIM y DMARC. Las cuotas y condiciones corresponden al plan de Brevo que elijas: revisa su panel antes de enviar correos a usuarios reales.

## Mantener SMTP local

```dotenv
FLUYE_MAIL_PROVIDER=smtp
FLUYE_SMTP_HOST=smtp.gmail.com
FLUYE_SMTP_PORT=465
FLUYE_SMTP_USER=TU_CORREO
FLUYE_SMTP_PASSWORD=CONTRASENA_DE_APLICACION_PRIVADA
FLUYE_SMTP_FROM=Fluye <TU_CORREO>
```

El cambio a HTTPS es explícito. Si faltan datos de Brevo no se intenta SMTP como alternativa; así un error de configuración no provoca intentos por puertos bloqueados.

## Pruebas

`npm run verify:mail` prueba la API HTTPS con respuestas simuladas, sin enviar correos reales. `npm run verify` valida recuperación, resúmenes y comprobación SMTP con un servidor local de QA y una base MySQL aislada. Las claves nunca se incluyen en respuestas públicas ni errores.

## Referencias oficiales

- https://developers.brevo.com/reference/send-transac-email
- https://developers.brevo.com/reference/get-senders
- https://help.brevo.com/hc/en-us/articles/14925263522578-Comply-with-Gmail-Yahoo-and-Microsoft-s-requirements-for-email-senders
- https://docs.railway.com/networking/outbound-networking
