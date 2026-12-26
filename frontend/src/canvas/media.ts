import { useState } from 'react'
import { shareMedia, uploadMedia } from '../api/media'
import { errorMessage } from '../lib/utils'
import type { NodeElement } from '../sync/protocol'
import type { Point } from './geometry'

/** The same as in `MediaType.java`. */
const TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'video/mp4', 'video/webm']
/** The same as in `MediaController.java`. */
const MAX_BYTES = 20 * 1024 * 1024
/** The longest side when first placed. */
const MAX_SIDE = 480
const MIN_SIDE = 30
const FETCH_WITHIN_MS = 10_000

const STILL_PICTURE =
  'That website only shares a still picture of its GIF. To keep it moving, save the GIF and paste or drop the file'

export type PlacedFile = Required<Pick<NodeElement, 'shape' | 'media' | 'w' | 'h'>>

const isMediaId = (id: unknown) => typeof id === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)

const isYouTubeId = (id: unknown) => typeof id === 'string' && /^[\w-]{11}$/.test(id)

/** Whether an element shows a picture or video, rather than a shape with text. */
export const showsMedia = ({ media, youtube }: NodeElement) => Boolean(media ?? youtube)

/** Whether what an element shows, if anything, is safe to use in an address. */
export const hasValidMedia = (element: object) =>
  (!('media' in element) || isMediaId(element.media)) && (!('youtube' in element) || isYouTubeId(element.youtube))

export type YouTubeVideo = Required<Pick<NodeElement, 'shape' | 'youtube' | 'w' | 'h'>>

/** The video that some text is the address of, if it is nothing but that. Shorts are upright. */
export function youTubeVideo(text: string): YouTubeVideo | null {
  if (!/^https?:\/\/\S+$/i.test(text) || !URL.canParse(text)) return null
  const { hostname, pathname, searchParams } = new URL(text)
  const [, first, second] = pathname.split('/')
  const host = hostname.replace(/^(www|m|music)\./, '')
  let id: string | null | undefined
  if (host === 'youtu.be') id = first
  else if (host === 'youtube.com') id = first === 'watch' ? searchParams.get('v') : second
  if (!isYouTubeId(id)) return null
  const [w, h] = first === 'shorts' ? [270, 480] : [480, 270]
  return { shape: 'video', youtube: id as string, w, h }
}

/** Whether some text is nothing but the address of a picture or video. */
export const isMediaLink = (text: string) => /^https?:\/\/\S+\.(png|jpe?g|gif|webp|mp4|webm)([?#]\S*)?$/i.test(text)

/** The address of the picture in some copied HTML, if it has one. */
export const imageSource = (html: string): string | null =>
  new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.getAttribute('src') ?? null

const isUsable = (file: Blob) => TYPES.includes(file.type) && file.size <= MAX_BYTES

/** Gets a file from another website. Null when there isn't a usable one, or the website doesn't allow it. */
async function download(url: string): Promise<Blob | null> {
  try {
    const response = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(FETCH_WITHIN_MS)
    })
    const file = await response.blob()
    return response.ok && isUsable(file) ? file : null
  } catch {
    return null
  }
}

async function sizeOf(file: Blob): Promise<{ w: number; h: number }> {
  const url = URL.createObjectURL(file)
  try {
    if (file.type.startsWith('image/')) {
      const image = new Image()
      image.src = url
      await image.decode()
      return { w: image.naturalWidth, h: image.naturalHeight }
    }
    const video = document.createElement('video')
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve
      video.onerror = reject
      video.preload = 'metadata'
      video.src = url
    })
    return { w: video.videoWidth, h: video.videoHeight }
  } catch {
    throw new Error('Your browser can’t show this file. It may be damaged')
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function upload(boardId: string, file: Blob): Promise<PlacedFile> {
  if (!TYPES.includes(file.type)) throw new Error('Only PNG, JPEG, GIF, WebP, MP4, and WebM files work here')
  if (file.size > MAX_BYTES) throw new Error('Files can be up to 20 MB')
  const { w, h } = await sizeOf(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h))
  return {
    shape: file.type.startsWith('image/') ? 'image' : 'video',
    media: await uploadMedia(boardId, file),
    w: Math.max(MIN_SIDE, w * scale),
    h: Math.max(MIN_SIDE, h * scale)
  }
}

/** Uploads pasted and dropped files. `place` puts each on the board, centred on a point, once others can load it. */
export function useMediaPaste(boardId: string, place: (file: PlacedFile, center: Point) => void) {
  const [uploads, setUploads] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)

  const run = async (work: () => Promise<void>) => {
    setProblem(null)
    setUploads((count) => count + 1)
    try {
      await work()
    } catch (error) {
      setProblem(errorMessage(error))
    } finally {
      setUploads((count) => count - 1)
    }
  }

  return {
    uploads,
    problem,
    dismiss: () => setProblem(null),

    /** `source` is where a picture copied from a website came from. Copying turns a GIF into a still picture. */
    addFiles: (files: Blob[], { x, y }: Point, source: string | null) =>
      run(async () => {
        const original = files.length === 1 && source ? await download(source) : null
        for (const [i, file] of (original ? [original] : files).entries()) {
          place(await upload(boardId, file), { x: x + i * 24, y: y + i * 24 })
        }
        const lostMotion = !original && files[0]?.type === 'image/png' && /\.gif\b/i.test(source ?? '')
        if (lostMotion) setProblem(STILL_PICTURE)
      }),

    addLink: (url: string, center: Point, otherwise: () => void) =>
      run(async () => {
        const file = await download(url)
        if (file) place(await upload(boardId, file), center)
        else otherwise()
      }),

    /** For elements copied from another board. */
    share: (ids: string[], then: () => void) =>
      run(async () => {
        await Promise.all(ids.map((id) => shareMedia(boardId, id)))
        then()
      })
  }
}
