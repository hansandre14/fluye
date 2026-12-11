# Excepción de verificación del administrador de presentación

La excepción autorizada por el propietario solo corresponde a admin@fluye.pe. Requiere simultáneamente su rol admin, su identificador interno exacto en FLUYE_ADMIN_VERIFICATION_EXCEPTION_ID y una cuenta no suspendida ni marcada como demostración bloqueada. Sin esa variable, la verificación normal sigue vigente. Crear otra cuenta con el mismo correo o retirar el rol no concede la excepción.

El correo continúa sin verificar: no se modifica email_verified_at, no cambia la contraseña ni se amplían permisos. La excepción no prueba propiedad del buzón y no permite vincular Google sin una verificación real. La recuperación por correo no funciona si ese buzón no existe. Los demás usuarios conservan su verificación obligatoria.

Para revocarla, retirar FLUYE_ADMIN_VERIFICATION_EXCEPTION_ID de las variables del servicio y redesplegar. Para sustituir esta cuenta en el futuro, utilizar un correo real verificado. No publicar el identificador interno en archivos de configuración de ejemplo.

Validación: npm run verify:admin-exception (5 casos), npm run verify:i18n y npm run verify con MySQL y SMTP QA aislados. README y navegación inferior permanecen intactos.
