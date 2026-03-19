# Backend - Brassard IoT App

Backend Node.js/Express pour le suivi sportif avec brassard IoT.

## Stack

- Node.js + Express
- PostgreSQL
- Prisma
- JWT
- WebSocket (`/ws`)

## Mesures exploitees dans le projet

- BPM
- VFC / RMSSD
- Temperature corporelle
- ECG (`ecgValue`, `ecgLeadsOff`)
- Vitesse GPS
- Distance GPS cumulee
- Denivele positif cumule
- Coordonnees GPS et altitude

## Prerequis

- Node.js 20.19+ ou 22 LTS
- PostgreSQL

## Installation

```bash
npm install
```

## Configuration

1. Copier `.env.example` vers `.env`
2. Renseigner au minimum:
   - `DATABASE_URL`
   - `JWT_SECRET`
   - `JWT_REFRESH_SECRET`
   - `CORS_ORIGIN`

## Prisma

```bash
npm run prisma:generate
npx prisma migrate deploy
```

## Lancement

### Developpement

```bash
npm run dev
```

### Production simple

```bash
npm start
```

Ou avec PM2:

```bash
pm2 start ecosystem.config.cjs
```

## Endpoints utiles

- `GET /api/health`
- `POST /api/auth/login`
- `POST /api/auth/device/pair`
- `POST /api/auth/device/exchange`
- `GET /api/auth/profile`
- `GET /api/sessions`
- `GET /api/sensor-data/latest/me`
- `GET /api/goals`
- `GET /api/statistics`
- `WS /ws`

## Notes de production

- Les secrets JWT sont obligatoires en production.
- Le healthcheck teste maintenant l'API et PostgreSQL.
- Le rate limit couvre la connexion et l'echange d'appairage device.
- Pour un deploiement web simple, voir `../DEPLOYMENT.md`.
- Pour une exposition publique du device ESP32 sur Internet, il faut faire evoluer le firmware vers `HTTPS/WSS`.
