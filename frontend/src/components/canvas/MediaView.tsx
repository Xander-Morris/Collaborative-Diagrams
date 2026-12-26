import { useRef, useState } from 'react'
import { Play } from 'lucide-react'
import { mediaUrl } from '@/src/api/media'
import { cn } from '@/src/lib/utils'
import type { NodeElement } from '@/src/sync/protocol'
import { useCanvas } from '../../canvas/CanvasContext'

type Props = { element: NodeElement; selected: boolean }

/** A picture or video from the board's files, or a video from YouTube. */
export function MediaView({ element: { shape, media, youtube }, selected }: Props) {
  const { boardId } = useCanvas()
  const [failed, setFailed] = useState(false)
  const frame = cn('size-full', selected && 'outline-2 outline-brand')

  if (youtube) return <YouTube id={youtube} selected={selected} frame={frame} />
  if (failed) {
    return (
      <p className={cn('grid place-items-center bg-secondary p-2 text-center text-sm text-muted-foreground', frame)}>
        This file can’t be shown
      </p>
    )
  }
  const url = mediaUrl(boardId, media!)
  if (shape === 'video') return <Video url={url} selected={selected} frame={frame} onError={() => setFailed(true)} />
  return <img src={url} alt="" draggable={false} className={frame} onError={() => setFailed(true)} />
}

type VideoProps = { url: string; selected: boolean; frame: string; onError: () => void }

function Video({ url, selected, frame, onError }: VideoProps) {
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  /** From the first press of play until the end. */
  const [started, setStarted] = useState(false)
  // The browser's controls need drags for themselves, so while they show, dragging doesn't move the video.
  const controls = started && selected

  return (
    <>
      <video
        ref={video}
        src={url}
        preload="metadata"
        playsInline
        controls={controls}
        className={cn(frame, controls && 'nodrag nopan')}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setStarted(false)}
        onError={onError}
      />
      {!playing && !controls && (
        <PlayButton
          onClick={() => {
            setStarted(true)
            void video.current!.play()
          }}
        />
      )}
    </>
  )
}

/** Shows only a picture until it is played, so that opening a board doesn't load a player for every video. */
function YouTube({ id, selected, frame }: { id: string; selected: boolean; frame: string }) {
  const [started, setStarted] = useState(false)
  if (started) {
    return (
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1`}
        title="YouTube video"
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        // YouTube refuses to play without knowing which website it is on.
        referrerPolicy="strict-origin-when-cross-origin"
        // Clicks inside never reach the board. Until it is selected, they go to the board, so it can be moved.
        className={cn(frame, !selected && 'pointer-events-none')}
      />
    )
  }
  return (
    <>
      <img
        src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`}
        alt=""
        draggable={false}
        className={cn('bg-black object-cover', frame)}
      />
      <PlayButton onClick={() => setStarted(true)} />
    </>
  )
}

function PlayButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Play video"
      className="nodrag nopan absolute top-1/2 left-1/2 z-10 grid size-12 -translate-1/2 place-items-center rounded-full bg-black/60 text-white hover:bg-black/75"
      onClick={onClick}
    >
      <Play className="size-5 fill-current" />
    </button>
  )
}
