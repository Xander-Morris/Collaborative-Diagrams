/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Full wss:// address of the sync endpoint. Unset means /ws on this origin. */
  readonly VITE_WS_URL?: string
}
