/**
 * Instalación on-premise (servidor propio / VPN). Ver `docker/README.md`.
 *
 * Por defecto todo va al mismo origen que sirve el frontend; el nginx del
 * paquete on-premise hace proxy de /api/inventory/ y /api/auth/ a los backends.
 * Las URLs se pueden cambiar sin recompilar con `runtime-config/env.js`
 * (lo genera el contenedor a partir de INOUT_API_URL, AUTHORIZA_URL y
 * SHOTRA_API_URL), que define `window.__INOUT_CONFIG__` antes de cargar la app.
 */
interface InoutRuntimeConfig {
  apiUrl?: string;
  authorizaUrl?: string;
  shotraApiUrl?: string;
}

const runtime: InoutRuntimeConfig =
  (typeof window !== 'undefined' && (window as unknown as { __INOUT_CONFIG__?: InoutRuntimeConfig }).__INOUT_CONFIG__) || {};

const pick = (value: string | undefined, fallback: string) => (value && value.trim() ? value.trim().replace(/\/+$/, '') : fallback);

export const environment = {
  production: true,
  onPremise: true,
  apiUrl: pick(runtime.apiUrl, '/api/inventory'),
  cloudinary: {
    cloudName: '',
    uploadPreset: ''
  },
  auth: {
    tokenKey: 'authToken',
    // Igual que en la nube: el nginx recorta un "auth/" (ver docker/nginx.conf).
    authorizaUrl: pick(runtime.authorizaUrl, '/api/auth')
  },
  shotra: {
    apiUrl: pick(runtime.shotraApiUrl, '/api/shotra')
  }
};
