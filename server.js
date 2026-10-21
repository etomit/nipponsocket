// server.js
const express = require('express')
const http = require('http')
const cors = require('cors')
const { Server } = require('socket.io')

const app = express()
app.use(cors())
const server = http.createServer(app)

const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
})

// Gestion des états de chaque match
const matchStates = Object.create(null)
const inactiveMatches = new Map()
const configuredTtl = Number(process.env.MATCH_STATE_TTL_MS || 30 * 60 * 1000)
const matchStateTtl = Number.isFinite(configuredTtl) && configuredTtl > 0
  ? configuredTtl
  : 30 * 60 * 1000

// Preserve state during reconnects, then release matches with no remaining clients.
io.of('/').adapter.on('delete-room', (room) => {
  if (room.startsWith('match-')) inactiveMatches.set(room.slice(6), Date.now())
})

const cleanupTimer = setInterval(() => {
  const now = Date.now()
  for (const [matchId, inactiveSince] of inactiveMatches) {
    if (now - inactiveSince >= matchStateTtl) {
      delete matchStates[matchId]
      inactiveMatches.delete(matchId)
    }
  }
}, Math.min(matchStateTtl, 60 * 1000))
cleanupTimer.unref()

io.on('connection', (socket) => {
  console.log('Un client connecté')

  socket.on('joinMatch', (matchId) => {
    if (!['string', 'number'].includes(typeof matchId)) return
    inactiveMatches.delete(String(matchId))
    socket.join(`match-${matchId}`)
    if (!matchStates[matchId]) {
      matchStates[matchId] = {
        time: 0,
        running: false,
        scores: { 1: 0, 2: 0 },
        fautes: { 1: 0, 2: 0 }
      }
    }
    socket.emit('initState', matchStates[matchId])
  })

  socket.on('startTimer', (matchId) => {
    if (!matchStates[matchId] || !socket.rooms.has(`match-${matchId}`)) return
    matchStates[matchId].running = true
    io.to(`match-${matchId}`).emit('timerStarted')
  })

  socket.on('pauseTimer', (matchId) => {
    if (!matchStates[matchId] || !socket.rooms.has(`match-${matchId}`)) return
    matchStates[matchId].running = false
    io.to(`match-${matchId}`).emit('timerPaused')
  })

  socket.on('resetTimer', (matchId) => {
    if (!matchStates[matchId] || !socket.rooms.has(`match-${matchId}`)) return
    matchStates[matchId].time = 0
    matchStates[matchId].running = false
    io.to(`match-${matchId}`).emit('timerReset')
  })

  socket.on('tick', (matchId) => {
    if (!matchStates[matchId] || !socket.rooms.has(`match-${matchId}`)) return
    if (matchStates[matchId].running) {
      matchStates[matchId].time += 1
      io.to(`match-${matchId}`).emit('tick', matchStates[matchId].time)
    }
  })

  socket.on('updateScore', ({ matchId, player, delta }) => {
    if (!matchStates[matchId] || !socket.rooms.has(`match-${matchId}`)) return
    if (![1, 2, '1', '2'].includes(player) || !Number.isFinite(delta)) return
    matchStates[matchId].scores[player] += delta
    io.to(`match-${matchId}`).emit('scoreUpdated', matchStates[matchId].scores)
  })

  socket.on('updateFautes', ({ matchId, player, delta }) => {
    if (!matchStates[matchId] || !socket.rooms.has(`match-${matchId}`)) return
    if (![1, 2, '1', '2'].includes(player) || !Number.isFinite(delta)) return
    matchStates[matchId].fautes[player] += delta
    io.to(`match-${matchId}`).emit('fautesUpdated', matchStates[matchId].fautes)
  })

  socket.on('disconnect', () => {
    console.log('Un client s\'est déconnecté')
  })
})

app.get('/health', (_req, res) => res.json({ status: 'ok' }))

const port = Number(process.env.PORT || 3001)
server.listen(port, '0.0.0.0', () => {
  console.log(`Serveur WebSocket lancé sur le port ${server.address().port}`)
})
