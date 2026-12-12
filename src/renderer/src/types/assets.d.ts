/** Static assets imported by the renderer resolve to their served URL (electron-vite). */
declare module '*.svg' {
  const url: string
  export default url
}
