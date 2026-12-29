import { useSyncExternalStore } from 'react'
import { Volume2, VolumeX } from 'lucide-react'
import { onSoundChange, play, setSound, soundIsOn } from '@/src/lib/sound'
import { Button } from './ui/button'

export function SoundToggle() {
  const on = useSyncExternalStore(onSoundChange, soundIsOn)
  const label = on ? 'Turn sounds off' : 'Turn sounds on'
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={() => {
        setSound(!on)
        play('join')
      }}
    >
      {on ? <Volume2 /> : <VolumeX />}
    </Button>
  )
}
