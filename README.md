# nipponsocket

Serveur temps réel qui synchronise l'état d'un match entre plusieurs clients (écran d'affichage, table de marque…) : chronomètre, scores et fautes de deux joueurs.

Chaque match est identifié par un `matchId`. Tous les clients qui ont rejoint le même match reçoivent les mises à jour en direct. L'état reste en mémoire : il est conservé pendant les reconnexions, puis supprimé quand plus aucun client n'est connecté au match depuis `MATCH_STATE_TTL_MS`. Il est perdu au redémarrage du serveur.

Basé sur Node.js, [Express 5](https://expressjs.com/) et [Socket.IO 4](https://socket.io/).

## Lancer le serveur

Prérequis : Node.js 18 ou plus récent.

```bash
git clone https://github.com/etomit/nipponsocket.git
cd nipponsocket
npm ci
npm start
```

Le serveur écoute par défaut sur `http://localhost:3001`.

### Variables d'environnement (toutes facultatives)

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `PORT` | `3001` | Port d'écoute |
| `CORS_ORIGIN` | `*` | Origines autorisées, séparées par des virgules |
| `MATCH_STATE_TTL_MS` | `1800000` (30 min) | Durée de conservation d'un match sans client connecté |

Exemple :

```bash
PORT=8080 CORS_ORIGIN=https://mon-front.example.com npm start
```

### Tests

```bash
npm test
```

## API

### HTTP

- `GET /health` renvoie `{ "status": "ok" }`.

### Événements Socket.IO

Un client doit d'abord envoyer `joinMatch` : les autres événements sont ignorés pour un match qu'il n'a pas rejoint.

**Envoyés par le client**

| Événement | Paramètre | Effet |
| --- | --- | --- |
| `joinMatch` | `matchId` (chaîne ou nombre) | Rejoint le match (le crée si besoin) |
| `startTimer` | `matchId` | Démarre le chrono |
| `pauseTimer` | `matchId` | Met le chrono en pause |
| `resetTimer` | `matchId` | Remet le chrono à 0 et l'arrête |
| `tick` | `matchId` | Ajoute 1 au chrono s'il tourne (le client envoie `tick` à chaque seconde) |
| `updateScore` | `{ matchId, player: 1 \| 2, delta }` | Ajoute `delta` (entier, peut être négatif) au score du joueur |
| `updateFautes` | `{ matchId, player: 1 \| 2, delta }` | Ajoute `delta` aux fautes du joueur |

**Envoyés par le serveur**

| Événement | Données | Destinataires |
| --- | --- | --- |
| `initState` | `{ time, running, scores: { 1, 2 }, fautes: { 1, 2 } }` | Le client qui vient de rejoindre |
| `timerStarted` | — | Tout le match |
| `timerPaused` | — | Tout le match |
| `timerReset` | — | Tout le match |
| `tick` | `time` (nombre) | Tout le match |
| `scoreUpdated` | `{ 1, 2 }` | Tout le match |
| `fautesUpdated` | `{ 1, 2 }` | Tout le match |

Exemple de client :

```js
import { io } from 'socket.io-client'

const socket = io('http://localhost:3001')
socket.emit('joinMatch', 'finale')
socket.on('initState', (state) => console.log(state))
socket.on('scoreUpdated', (scores) => console.log(scores))
socket.emit('updateScore', { matchId: 'finale', player: 1, delta: 1 })
```
