# Rotación de TOTP: regresión de navegador (datos ficticios)
Ejecutar contra una copia local de STAGING, nunca contra el proyecto alojado ni con cuentas reales.
El script intercepta las solicitudes de Auth/PostgREST hacia localhost y simula respuestas de Supabase. No utiliza ni prueba ningún secreto real.

1. Compilar y arrancar Next.js con `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_fixture`.
2. Tener `playwright-core` disponible en un entorno aislado para esta prueba y Chromium compatible.
3. Con el servidor en localhost, ejecutar `PAYMENTS_CHROMIUM=/ruta/a/chromium node tests/auth/mfa-rotation.mjs http://127.0.0.1:3145`.

Verificar luego en Staging con usuario de prueba y ambos autenticadores disponibles: iniciar sesión con el anterior, agregar y verificar el nuevo, cerrar sesión, entrar con el nuevo, confirmar selección del anterior y verificar otra vez el código del nuevo, retirar el anterior e iniciar sesión nuevamente con el nuevo. No compartir QR, OTP, contraseñas ni tokens. No usar varios dispositivos para rotar simultáneamente: la aplicación serializa retiros en pestañas del mismo navegador, pero el API de Supabase no proporciona una operación atómica de "retirar solo si queda otro factor" entre dispositivos. No retirar el último ni hacer retiros directos.
