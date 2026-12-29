import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

const audio = { state: 'running', resumed: 0, pitches: [] as number[] }

class FakeAudioContext {
  currentTime = 0
  destination = {}
  get state() {
    return audio.state
  }
  resume = async () => void audio.resumed++
  createGain = () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: () => {} })
  createOscillator = () => ({
    frequency: { setValueAtTime: (pitch: number) => audio.pitches.push(pitch), exponentialRampToValueAtTime() {} },
    connect: (next: object) => next,
    start() {},
    stop() {}
  })
}

/** Says whether someone has used the page, which jsdom doesn't. */
const clicked = (hasBeenActive: boolean) => Object.assign(navigator, { userActivation: { hasBeenActive } })

/** Loads it afresh, as a new visit would. */
async function visit() {
  vi.resetModules()
  return import('@/src/lib/sound')
}

beforeEach(() => {
  localStorage.clear()
  Object.assign(audio, { state: 'running', resumed: 0, pitches: [] })
  vi.stubGlobal('AudioContext', FakeAudioContext)
  clicked(true)
})

test('shapes appearing in a row play a tune, which starts again after a pause', async () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(10_000)
  const { play } = await visit()
  play('add')
  play('add')
  const [first, , second] = audio.pitches
  expect(second).not.toBe(first)
  now.mockReturnValue(20_000)
  play('add')
  expect(audio.pitches[4]).toBe(first)
})

test('it keeps quiet until someone has clicked, and in a hidden tab', async () => {
  const { play } = await visit()
  clicked(false)
  play('join')
  clicked(true)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  play('join')
  expect(audio.pitches).toEqual([])
  hidden.mockReturnValue(false)
  audio.state = 'suspended'
  play('join')
  expect(audio.pitches).toHaveLength(2)
  expect(audio.resumed).toBe(1)
})

test('turning sounds off is remembered', async () => {
  await visit()
  const { SoundToggle } = await import('@/src/components/SoundToggle')
  render(<SoundToggle />)
  fireEvent.click(screen.getByRole('button', { name: 'Turn sounds off' }))
  expect(audio.pitches).toEqual([])
  expect((await visit()).soundIsOn()).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Turn sounds on' }))
  expect(audio.pitches).not.toEqual([])
  expect((await visit()).soundIsOn()).toBe(true)
})

test('it works where storage is blocked', async () => {
  const refuse = () => {
    throw new Error('Refused')
  }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse)
  const { setSound, soundIsOn } = await visit()
  expect(soundIsOn()).toBe(true)
  setSound(false)
  expect(soundIsOn()).toBe(false)
})
