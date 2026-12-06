import { assert, test } from 'orca/testing'
import { classify, hostOf, soundFor, withOverride } from './worker'

test('sets and removes one host override, dropping a host left empty', () => {
  const one = withOverride('{oops', 'ssh:box', 'done', '/tmp/a.wav')
  assert.deepEqual(JSON.parse(one), { 'ssh:box': { done: '/tmp/a.wav' } })
  const two = withOverride(one, 'ssh:box', 'failed', '/tmp/b.wav')
  assert.deepEqual(JSON.parse(withOverride(two, 'ssh:box', 'done', '')), { 'ssh:box': { failed: '/tmp/b.wav' } })
  assert.equal(withOverride(one, 'ssh:box', 'done', ''), '{}')
})

const status = (state: 'working' | 'blocked' | 'waiting' | 'done', mainAgent?: object) =>
  ({ workspaceId: 'w1', paneKey: 'p1', state, receivedAt: 0, mainAgent }) as Parameters<typeof classify>[0]

test('classifies status changes into sound types', () => {
  assert.equal(classify(status('working')), null)
  assert.equal(classify(status('blocked')), 'permission')
  assert.equal(classify(status('waiting')), 'permission')
  assert.equal(classify(status('done')), 'done')
  assert.equal(classify(status('done', { state: 'done', outcome: 'failure', stateStartedAt: 0 })), 'failed')
  assert.equal(classify(status('done', { state: 'done', outcome: 'interruption', stateStartedAt: 0 })), null)
  // A subagent is done but the main agent still works: no sound.
  assert.equal(classify(status('done', { state: 'working', stateStartedAt: 0 })), null)
})

test('picks host override, then the setting, then the default', () => {
  const overrides = '{"ssh:box": {"done": "/tmp/box.wav"}}'
  assert.equal(soundFor('done', 'ssh:box', { done: '/tmp/done.wav' }, overrides), '/tmp/box.wav')
  assert.equal(soundFor('done', 'local', { done: '/tmp/done.wav' }, overrides), '/tmp/done.wav')
  assert.equal(soundFor('failed', 'ssh:box', { failed: 'none' }, overrides), null)
  // Broken JSON falls back instead of going silent; an empty setting gives a system sound path.
  assert.equal(soundFor('done', 'ssh:box', { done: '/tmp/done.wav' }, '{oops'), '/tmp/done.wav')
  assert.match(soundFor('choice', 'local', {}, '') ?? '', /[\\/]/)
})

test('reads the host out of an identity workspace id', () => {
  assert.equal(hostOf('identity:wt2:local:f9d571ab-8e34-4ae2-9e70-b0f23d306814'), 'local')
  assert.equal(hostOf('identity:wt2:ssh:box:f9d571ab-8e34-4ae2-9e70-b0f23d306814'), 'ssh:box')
  assert.equal(hostOf('e1675b2f::C:\\Users\\me'), null)
})