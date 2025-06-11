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
const matchStates = {} // { matchId: { time: 0, running: false, scores: {1: 0, 2: 0}, fautes: {1: 0, 2: 0} } }

io.on('connection', (socket) => {
  console.log('Un client connecté')

  socket.on('joinMatch', (matchId) => {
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
    matchStates[matchId].running = true
    io.to(`match-${matchId}`).emit('timerStarted')
  })

  socket.on('pauseTimer', (matchId) => {
    matchStates[matchId].running = false
    io.to(`match-${matchId}`).emit('timerPaused')
  })

  socket.on('resetTimer', (matchId) => {
    matchStates[matchId].time = 0
    matchStates[matchId].running = false
    io.to(`match-${matchId}`).emit('timerReset')
  })

  socket.on('tick', (matchId) => {
    if (matchStates[matchId].running) {
      matchStates[matchId].time += 1
      io.to(`match-${matchId}`).emit('tick', matchStates[matchId].time)
    }
  })

  socket.on('updateScore', ({ matchId, player, delta }) => {
    matchStates[matchId].scores[player] += delta
    io.to(`match-${matchId}`).emit('scoreUpdated', matchStates[matchId].scores)
  })

  socket.on('updateFautes', ({ matchId, player, delta }) => {
    matchStates[matchId].fautes[player] += delta
    io.to(`match-${matchId}`).emit('fautesUpdated', matchStates[matchId].fautes)
  })

  socket.on('disconnect', () => {
    console.log('Un client s\'est déconnecté')
  })
})

server.listen(3001, () => {
  console.log('🟢 Serveur WebSocket lancé sur http://localhost:3001')
})
