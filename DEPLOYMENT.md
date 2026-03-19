# Déploiement

> Pour un démarrage rapide avec Ngrok + Vercel (tests locaux), voir le **[README.md](../README.md)** à la racine du projet.

---

## Option A — Tests rapides : Ngrok + Vercel

Voir `README.md` pour les instructions complètes.

Résumé :
1. `cd backend && npm run dev` — backend sur port 3000
2. `ngrok http 3000` — URL publique temporaire
3. Mettre l'URL Ngrok dans `frontend/.env` (`VITE_API_URL`, `VITE_WS_URL`)
4. `cd frontend && vercel --prod` — déploiement Vercel
5. Mettre l'URL Vercel dans `backend/.env` (`CORS_ORIGIN`)

---

## Option B — Production complète sur VPS

Ce projet peut etre deploye simplement sur un seul VPS Linux avec:

- `frontend` React/Vite servi par `Nginx`
- `backend` Node.js lance avec `PM2`
- `PostgreSQL`

## Prerequis

- Ubuntu 22.04 ou 24.04
- Node.js 22 LTS ou Node.js 20.19+
- Nginx
- PM2
- PostgreSQL
- Un nom de domaine

## 1. Variables d'environnement

### Backend

Copier `backend/.env.example` vers `backend/.env` puis adapter:

- `DATABASE_URL`
- `JWT_SECRET`
- `JWT_REFRESH_SECRET`
- `CORS_ORIGIN`

### Frontend

Le frontend peut fonctionner de deux manieres:

1. Sans variables si `Nginx` sert le frontend et reverse-proxy `/api` et `/ws` vers le backend.
2. Avec `frontend/.env.example` si vous utilisez des domaines separes.

## 2. Backend

Dans `backend/`:

```bash
npm ci
npx prisma generate
npx prisma migrate deploy
pm2 start ecosystem.config.cjs
pm2 save
```

## 3. Frontend

Dans `frontend/`:

```bash
npm ci
npm run build
```

Le contenu a servir est genere dans `frontend/dist`.

## 4. Nginx

Exemple de principe:

- `/` -> `frontend/dist`
- `/api` -> `http://127.0.0.1:3000/api`
- `/ws` -> `http://127.0.0.1:3000/ws`

Un exemple minimal est fourni dans `deploy/nginx.example.conf`.

Points importants:

- activer HTTPS avec Let's Encrypt
- activer le proxy WebSocket pour `/ws`
- conserver le meme domaine pour le frontend si vous voulez eviter de regler `VITE_API_URL` et `VITE_WS_URL`

## 5. Verification

Verifier:

- `https://votre-domaine/api/health`
- connexion utilisateur web
- session athlete en live
- ecriture des donnees dans PostgreSQL

## Limites connues

- Le firmware ESP32 utilise encore `http://` et `ws://`. Pour une exposition Internet publique, il faut passer a `HTTPS/WSS`.
- Le pair code et certaines donnees live sont conservees en memoire du backend. Pour un projet academique sur une seule instance, c'est acceptable. Pour une vraie architecture multi-instance, il faudrait Redis ou une autre persistence partagee.
