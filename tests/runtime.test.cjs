const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const path = require('node:path')
const { test } = require('node:test')
const { setTimeout: delay } = require('node:timers/promises')

class PollingClient {
  constructor(base) { this.base = base }
  url() { return `${this.base}/socket.io/?EIO=4&transport=polling${this.sid ? `&sid=${this.sid}` : ''}` }
  async post(packet) {
    const response = await fetch(this.url(), { method: 'POST', body: packet })
    assert.equal(response.status, 200)
  }
  async connect() {
    const response = await fetch(this.url())
    this.sid = JSON.parse((await response.text()).slice(1)).sid
    await this.post('40')
    await (await fetch(this.url())).text()
    return this
  }
  async send(event, payload) { await this.post(`42${JSON.stringify([event, payload])}`) }
  async receive(event) {
    for (;;) {
      const packets = (await (await fetch(this.url())).text()).split('\x1e')
      for (const packet of packets) {
        if (packet === '2') await this.post('3')
        if (packet.startsWith('42')) {
          const [name, payload] = JSON.parse(packet.slice(2))
          if (name === event) return payload
        }
      }
    }
  }
  async join(matchId) {
    await this.send('joinMatch', matchId)
    return this.receive('initState')
  }
  async close() { await this.post('1') }
}

test('custom PORT, live state, reconnect grace and inactive match eviction', { timeout: 10000 }, async (t) => {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: '0', MATCH_STATE_TTL_MS: '250' },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  t.after(() => child.kill())
  const port = await new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('exit', (code) => reject(new Error(`server exited: ${code}`)))
    child.stdout.on('data', (chunk) => {
      const match = chunk.toString().match(/port (\d+)/)
      if (match) resolve(Number(match[1]))
    })
  })
  const base = `http://127.0.0.1:${port}`
  assert.deepEqual(await (await fetch(`${base}/health`)).json(), { status: 'ok' })
  const first = await new PollingClient(base).connect()
  assert.equal((await first.join('match-a')).scores[1], 0)
  await first.send('updateScore', { matchId: 'match-a', player: 1, delta: 3 })
  assert.equal((await first.receive('scoreUpdated'))[1], 3)
  const second = await new PollingClient(base).connect()
  assert.equal((await second.join('match-a')).scores[1], 3)
  await first.close()
  await delay(600)
  assert.equal((await second.join('match-a')).scores[1], 3, 'live room must not expire')
  await second.close()
  const reconnect = await new PollingClient(base).connect()
  assert.equal((await reconnect.join('match-a')).scores[1], 3, 'short reconnect keeps state')
  await reconnect.send('startTimer', 'missing-match')
  assert.equal((await fetch(`${base}/health`)).status, 200)
  await reconnect.close()
  await delay(600)
  const fresh = await new PollingClient(base).connect()
  assert.equal((await fresh.join('match-a')).scores[1], 0, 'unused state must expire')
  await fresh.close()
})
