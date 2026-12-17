# Frontend de InOut on-premise

Esta carpeta y el `Dockerfile` de la raíz construyen el frontend para instalar
InOut en un servidor propio (red privada, VPN o VPS). La versión en la nube
sigue desplegándose en Amplify con la configuración `production`.

El instructivo completo de instalación está en el repositorio del backend:
`Backend_Inout/onprem/INSTALACION.md`.

## Compilar sin Docker

```bash
npm ci --legacy-peer-deps
npm run build:onprem      # genera src/index.onprem.html y compila con environment.onprem.ts
```

Queda en `dist/Frontend_Inout/browser`. Por defecto la app llama a la API en el
mismo origen (`/api/inventory` y `/api/auth`), así que el servidor web debe hacer
proxy de esas rutas (ver `Backend_Inout/onprem/nginx/`).

## URL de la API configurable

Sin recompilar: `runtime-config/env.js` define `window.__INOUT_CONFIG__`:

```js
window.__INOUT_CONFIG__ = {
  apiUrl: "https://inout.miempresa.local/api/inventory",
  authorizaUrl: "https://inout.miempresa.local/api/auth",
  shotraApiUrl: ""
};
```

En la imagen Docker ese archivo se genera al arrancar con las variables
`INOUT_API_URL`, `AUTHORIZA_URL` y `SHOTRA_API_URL` (vacías = mismo origen).

Nota: igual que en la nube, `authorizaUrl` termina en `/api/auth` y el proxy
recorta ese `auth/` al reenviar a Authoriza (`/api/auth/auth/login` → `/api/auth/login`).
