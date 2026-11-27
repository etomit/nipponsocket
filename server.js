// server.js
const express = require('express')
const http = require('http')
const cors = require('cors')
const { Server } = require('socket.io')

const DEFAULT_TTL_MS = 30 * 60 * 1000
const MAX_MATCH_ID_LENGTH = 128
const ROOM_PREFIX = 'match-'

// Origines autorisées : liste séparée par des virgules dans CORS_ORIGIN, '*' par défaut.
const corsOrigin = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : '*'

const configuredTtl = Number(process.env.MATCH_STATE_TTL_MS || DEFAULT_TTL_MS)
const matchStateTtl = Number.isFinite(configuredTtl) && configuredTtl > 0 ? configuredTtl : DEFAULT_TTL_MS

const app = express()
app.use(cors({ origin: corsOrigin }))
const server = http.createServer(app)

const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST']
  }
})

// État de chaque match (clé : identifiant normalisé en chaîne)
const matchStates = new Map()
// Matchs sans plus aucun client connecté, avec la date à laquelle la salle s'est vidée
const inactiveMatches = new Map()

// Accepte un identifiant chaîne ou nombre, renvoie null sinon.
function normalizeMatchId (matchId) {
  if (typeof matchId === 'number' && Number.isFinite(matchId)) return String(matchId)
  if (typeof matchId === 'string' && matchId.length <= MAX_MATCH_ID_LENGTH) return matchId
  return null
}

const roomOf = (id) => ROOM_PREFIX + id

// Conserve l'état pendant les reconnexions, puis libère les matchs sans client restant.
io.of('/').adapter.on('delete-room', (room) => {
  if (room.startsWith(ROOM_PREFIX)) inactiveMatches.set(room.slice(ROOM_PREFIX.length), Date.now())
})

const cleanupTimer = setInterval(() => {
  const now = Date.now()
  for (const [id, inactiveSince] of inactiveMatches) {
    if (now - inactiveSince >= matchStateTtl) {
      matchStates.delete(id)
      inactiveMatches.delete(id)
    }
  }
}, Math.min(matchStateTtl, 60 * 1000))
cleanupTimer.unref()

io.on('connection', (socket) => {
  console.log('Un client connecté')

  // Renvoie { id, state } si le match existe et que ce socket l'a rejoint, sinon null.
  const joinedMatch = (matchId) => {
    const id = normalizeMatchId(matchId)
    if (id === null || !socket.rooms.has(roomOf(id))) return null
    const state = matchStates.get(id)
    return state ? { id, state } : null
  }

  socket.on('joinMatch', (matchId) => {
    const id = normalizeMatchId(matchId)
    if (id === null) return
    inactiveMatches.delete(id)
    socket.join(roomOf(id))
    if (!matchStates.has(id)) {
      matchStates.set(id, {
        time: 0,
        running: false,
        scores: { 1: 0, 2: 0 },
        fautes: { 1: 0, 2: 0 }
      })
    }
    socket.emit('initState', matchStates.get(id))
  })

  socket.on('startTimer', (matchId) => {
    const match = joinedMatch(matchId)
    if (!match) return
    match.state.running = true
    io.to(roomOf(match.id)).emit('timerStarted')
  })

  socket.on('pauseTimer', (matchId) => {
    const match = joinedMatch(matchId)
    if (!match) return
    match.state.running = false
    io.to(roomOf(match.id)).emit('timerPaused')
  })

  socket.on('resetTimer', (matchId) => {
    const match = joinedMatch(matchId)
    if (!match) return
    match.state.time = 0
    match.state.running = false
    io.to(roomOf(match.id)).emit('timerReset')
  })

  socket.on('tick', (matchId) => {
    const match = joinedMatch(matchId)
    if (!match || !match.state.running) return
    match.state.time += 1
    io.to(roomOf(match.id)).emit('tick', match.state.time)
  })

  // updateScore / updateFautes : { matchId, player: 1|2, delta: entier }
  const onCounterUpdate = (field, eventName) => (payload) => {
    if (!payload || typeof payload !== 'object') return
    const { matchId, player, delta } = payload
    const match = joinedMatch(matchId)
    if (!match || ![1, 2, '1', '2'].includes(player) || !Number.isSafeInteger(delta)) return
    const counters = match.state[field]
    const next = counters[player] + delta
    if (!Number.isSafeInteger(next)) return
    counters[player] = next
    io.to(roomOf(match.id)).emit(eventName, counters)
  }

  socket.on('updateScore', onCounterUpdate('scores', 'scoreUpdated'))
  socket.on('updateFautes', onCounterUpdate('fautes', 'fautesUpdated'))

  socket.on('disconnect', () => {
    console.log('Un client s\'est déconnecté')
  })
})

app.get('/health', (_req, res) => res.json({ status: 'ok' }))

const port = Number(process.env.PORT || 3001)
server.listen(port, '0.0.0.0', () => {
  console.log(`Serveur WebSocket lancé sur le port ${server.address().port}`)
})
