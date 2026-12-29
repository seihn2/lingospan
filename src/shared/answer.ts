export const maxAssetBytes = 12 * 1024 * 1024
export type AudioAsset = {
  kind: 'audio'
  bytes: Uint8Array
  offset: number
  whole: boolean
  transcript: string
}
export type ReplyAsset = AudioAsset | { kind: 'image'; offset: number; mime: string; bytes: Uint8Array }
