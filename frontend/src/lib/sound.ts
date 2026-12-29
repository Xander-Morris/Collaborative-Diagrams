/** Every sound is made here from plain tones, so there are no files to download. */
type Tone = {
  /** Seconds after the sound starts. */
  at?: number
  pitch: number
  /** Where the pitch slides to. */
  to?: number
  /** Seconds until it has faded out. */
  length: number
  wave?: OscillatorType
  volume?: number
}

const SOUNDS = {
  connect: [{ pitch: 660, to: 880, length: 0.09, volume: 0.35 }],
  remove: [{ pitch: 420, to: 140, length: 0.16, wave: 'triangle', volume: 0.7 }],
  drop: [{ pitch: 190, to: 120, length: 0.08, wave: 'triangle', volume: 0.8 }],
  pick: [{ pitch: 900, length: 0.035, volume: 0.3 }],
  join: [
    { pitch: 523, length: 0.18, volume: 0.6 },
    { at: 0.09, pitch: 784, length: 0.28, volume: 0.6 }
  ],
  success: [
    { pitch: 523, length: 0.2, volume: 0.6 },
    { at: 0.09, pitch: 659, length: 0.2, volume: 0.6 },
    { at: 0.18, pitch: 784, length: 0.2, volume: 0.6 },
    { at: 0.27, pitch: 1047, length: 0.5, volume: 0.6 }
  ],
  refused: [
    { pitch: 233, length: 0.14, wave: 'triangle', volume: 0.8 },
    { at: 0.12, pitch: 185, length: 0.22, wave: 'triangle', volume: 0.8 }
  ]
} satisfies Record<string, Tone[]>

export type Sound = keyof typeof SOUNDS | 'add'

/** Two octaves without a note that clashes with another, so shapes appearing in any rhythm sound like a tune. */
const SCALE = [392, 440, 523, 587, 659, 784, 880, 1047, 1175, 1319]
/** Climbs in small steps back and forth, which is less like an alarm than a straight run up. */
const TUNE = [0, 2, 1, 3, 5, 4, 6, 5, 7, 9, 8, 6, 7, 5, 3, 4, 2]
/** After this long, the tune starts again. */
const PAUSE_MS = 1500

let place = 0
let lastNote = -Infinity

function nextNote(): Tone[] {
  const now = performance.now()
  place = now - lastNote > PAUSE_MS ? 0 : (place + 1) % TUNE.length
  lastNote = now
  const pitch = SCALE[TUNE[place]]
  return [
    { pitch: pitch * 0.75, to: pitch, length: 0.2, volume: 0.6 },
    { pitch: pitch * 2, length: 0.08, volume: 0.12 }
  ]
}

const KEY = 'sound'
const listeners = new Set<() => void>()

function load(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true // Storage can be blocked.
  }
}

let on = load()

export const soundIsOn = () => on

export function onSoundChange(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Remembered in this browser, for every board. */
export function setSound(next: boolean) {
  on = next
  try {
    localStorage.setItem(KEY, next ? 'on' : 'off')
  } catch {
    // Still applies until the page closes.
  }
  listeners.forEach((listener) => listener())
}

const MASTER_VOLUME = 0.12
let context: AudioContext | undefined

export function play(sound: Sound) {
  // Browsers refuse sound until someone has clicked or typed. A board in another tab should keep quiet.
  if (!on || document.hidden || !navigator.userActivation?.hasBeenActive) return
  context ??= new AudioContext()
  // Such as after a phone was locked.
  if (context.state === 'suspended') void context.resume()
  for (const tone of sound === 'add' ? nextNote() : SOUNDS[sound]) sing(context, tone)
}

function sing(audio: AudioContext, { at = 0, pitch, to = pitch, length, wave = 'sine', volume = 1 }: Tone) {
  const start = audio.currentTime + at
  const end = start + length
  const oscillator = audio.createOscillator()
  const gain = audio.createGain()
  oscillator.type = wave
  oscillator.frequency.setValueAtTime(pitch, start)
  oscillator.frequency.exponentialRampToValueAtTime(to, start + length / 2)
  // Starting or stopping at full volume would click.
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume * MASTER_VOLUME, start + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, end)
  oscillator.connect(gain).connect(audio.destination)
  oscillator.start(start)
  oscillator.stop(end)
}
