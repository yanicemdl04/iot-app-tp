# Brassard IoT — Guide de démarrage complet

Architecture cible :

```
[Frontend Vercel] ←→ [Backend local + Ngrok] ←→ [ESP32]
                              ↕
                        [PostgreSQL local]
```

---

## Prérequis

- Node.js >= 20.19
- PostgreSQL installé et démarré
- [Ngrok](https://ngrok.com/download) installé (`choco install ngrok` ou téléchargement direct)
- Compte [Vercel](https://vercel.com) (gratuit)
- [Vercel CLI](https://vercel.com/docs/cli) : `npm i -g vercel`

---

## 1. Backend — démarrage local

### 1.1 Variables d'environnement

```bash
cd backend
cp .env.example .env
```

Éditer `backend/.env` :

```env
NODE_ENV=development
PORT=3000

DATABASE_URL=postgresql://postgres:motdepasse@localhost:5432/brassard_iot

JWT_SECRET=une-chaine-secrete-longue
JWT_REFRESH_SECRET=une-autre-chaine-secrete

# Mettre l'URL Vercel du frontend + localhost pour le dev
CORS_ORIGIN=https://mon-app.vercel.app,http://localhost:5173
CORS_ALLOW_NO_ORIGIN=true
TRUST_PROXY=1
```

### 1.2 Base de données

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
# (optionnel) données de test :
npm run prisma:seed
```

### 1.3 Démarrer le backend

```bash
npm run dev        # développement avec rechargement automatique
# ou
npm start          # production
```

Le backend écoute sur `http://0.0.0.0:3000` (accessible depuis le réseau local et Ngrok).

Vérification : `http://localhost:3000/api/health`

---

## 2. Ngrok — exposer le backend publiquement

### 2.1 Authentification Ngrok (une seule fois)

Créer un compte sur [ngrok.com](https://ngrok.com), récupérer le token dans le dashboard, puis :

```bash
ngrok config add-authtoken <VOTRE_TOKEN_NGROK>
```

### 2.2 Démarrer Ngrok

Dans un terminal séparé (le backend doit être démarré) :

```bash
ngrok http 3000
```

Ngrok affiche une URL publique de la forme :

```
Forwarding  https://xxxx-xx-xx-xx-xx.ngrok-free.app -> http://localhost:3000
```

**Copier cette URL** — elle change à chaque redémarrage de Ngrok (sauf plan payant avec domaine fixe).

### 2.3 Mettre à jour le frontend avec l'URL Ngrok

Dans `frontend/.env` (créer depuis `.env.example`) :

```env
VITE_API_URL=https://xxxx-xx-xx-xx-xx.ngrok-free.app/api
VITE_WS_URL=wss://xxxx-xx-xx-xx-xx.ngrok-free.app/ws
```

> Pour le WebSocket, Ngrok supporte nativement le protocole `wss://` sur la même URL HTTPS.

### 2.4 Mettre à jour le CORS du backend

Dans `backend/.env`, ajouter l'URL Vercel du frontend dans `CORS_ORIGIN` :

```env
CORS_ORIGIN=https://mon-app.vercel.app,http://localhost:5173
```

Redémarrer le backend après modification.

---

## 3. Frontend — déploiement sur Vercel

### 3.1 Déploiement initial

```bash
cd frontend
npm install
vercel
```

Suivre les instructions CLI :
- Framework : **Vite**
- Build command : `npm run build`
- Output directory : `dist`

### 3.2 Variables d'environnement sur Vercel

Dans le dashboard Vercel → Settings → Environment Variables, ajouter :

| Variable | Valeur |
|---|---|
| `VITE_API_URL` | `https://xxxx-xx-xx-xx-xx.ngrok-free.app/api` |
| `VITE_WS_URL` | `wss://xxxx-xx-xx-xx-xx.ngrok-free.app/ws` |

Puis redéployer :

```bash
vercel --prod
```

> **Important** : à chaque redémarrage de Ngrok, l'URL change. Il faut mettre à jour les variables Vercel et redéployer, ou utiliser un domaine Ngrok fixe (plan payant).

### 3.3 Développement local avec le frontend

```bash
cd frontend
cp .env.example .env
# Éditer .env avec l'URL Ngrok courante
npm run dev
```

---

## 4. ESP32 — configuration et connexion

### 4.1 Provisionnement via Serial (méthode recommandée)

L'ESP32 accepte des commandes JSON sur le port série (115200 bauds).

Depuis le Serial Monitor de l'IDE Arduino, envoyer :

```json
{"type":"provision","ssid":"NomDuWifi","password":"MotDePasseWifi","serverIP":"xxxx-xx-xx-xx-xx.ngrok-free.app","serverPort":443}
```

> Avec Ngrok HTTPS, utiliser le port **443** et le host sans `https://`.

### 4.2 Modifier les valeurs par défaut dans le code

Dans `esp32/athlete_device_client.ino`, modifier les constantes en haut du fichier :

```cpp
const char* defaultSsid     = "NomDuWifi";
const char* defaultPassword = "MotDePasseWifi";
const char* defaultServerIP = "xxxx-xx-xx-xx-xx.ngrok-free.app";
const int   defaultServerPort = 443;
```

> Le firmware utilise `WebSocketsClient` qui supporte le port 443 pour WSS.
> Si Ngrok expose en HTTP simple (port 80), utiliser `defaultServerPort = 80`.

### 4.3 Appairage de l'ESP32 avec un compte ATHLETE

1. Dans l'interface web (frontend), se connecter avec un compte ATHLETE.
2. Aller dans la section **Appairage** et générer un code de paire.
3. Envoyer le code via Serial à l'ESP32 :

```json
{"type":"provision","pairCode":"ABC123","pairVerifier":"XYZ456"}
```

L'ESP32 échange le code contre un token JWT et se connecte automatiquement.

### 4.4 Flux de communication ESP32

```
ESP32 → HTTP POST /api/auth/device/exchange  (obtenir token)
ESP32 → WSS  wss://ngrok-url/ws              (connexion WebSocket)
ESP32 → WS   {"type":"auth", "token":"..."}  (authentification)
ESP32 → WS   {"type":"create_session"}       (démarrer session)
ESP32 → WS   {"type":"sensor_data", ...}     (envoi données toutes les 5s)
ESP32 → WS   {"type":"end_session"}          (fin session)
```

---

## 5. Structure de communication complète

```
┌─────────────────┐     HTTPS/WSS      ┌──────────────────────┐
│  Frontend Vercel│ ←────────────────→ │  Backend local:3000  │
│  (React/Vite)   │                    │  (Node/Express/WS)   │
└─────────────────┘                    └──────────┬───────────┘
                                                  │
                         ┌────────────────────────┘
                         │  Ngrok tunnel
                         │  https://xxxx.ngrok-free.app
                         │
              ┌──────────▼──────────┐       ┌─────────────┐
              │      ESP32          │       │  PostgreSQL  │
              │  (athlete_device)   │       │  (local)     │
              └─────────────────────┘       └─────────────┘
```

- **Frontend → Backend** : API REST (`/api/*`) + WebSocket (`/ws`) via URL Ngrok
- **ESP32 → Backend** : HTTP pour l'auth, WebSocket pour les données temps réel
- **Backend → PostgreSQL** : Prisma ORM, connexion locale
- **Backend → Frontend** : broadcast WebSocket des données capteurs en temps réel

---

## 6. Test de l'ensemble du système

### Ordre de démarrage

```
1. PostgreSQL (service système)
2. Backend : npm run dev  (dans backend/)
3. Ngrok   : ngrok http 3000
4. Frontend: npm run dev  (dans frontend/) ou déployé sur Vercel
5. ESP32   : flasher et provisionner via Serial
```

### Vérifications

| Étape | URL / Action | Résultat attendu |
|---|---|---|
| Backend health | `http://localhost:3000/api/health` | `{"success":true}` |
| Ngrok health | `https://xxxx.ngrok-free.app/api/health` | `{"success":true}` |
| Login frontend | Page de connexion | Token stocké dans localStorage |
| WebSocket | Ouvrir l'app, onglet réseau | Connexion WS établie |
| ESP32 Serial | Monitor 115200 bauds | `Authentification reussie (ATHLETE)` |
| Données live | Dashboard frontend | Données capteurs en temps réel |

### Test WebSocket manuel (navigateur console)

```js
const ws = new WebSocket('wss://xxxx.ngrok-free.app/ws');
ws.onmessage = (e) => console.log(JSON.parse(e.data));
ws.onopen = () => ws.send(JSON.stringify({type:'auth', token: localStorage.getItem('auth_token'), clientType:'web'}));
```

---

## 7. Limites connues et notes

- L'URL Ngrok change à chaque redémarrage (plan gratuit). Pour un URL fixe, utiliser un domaine Ngrok payant ou déployer le backend sur un VPS (voir `DEPLOYMENT.md`).
- Le firmware ESP32 utilise `http://` et `ws://` par défaut. Avec Ngrok HTTPS, passer le port à 443 dans le provisionnement.
- Les données de session live sont en mémoire du backend. Un redémarrage du backend termine les sessions actives.
- Pour la production complète sur VPS, voir `DEPLOYMENT.md`.
