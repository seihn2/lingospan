// Force a same-origin packaged asset, including for modules below Vite's inline threshold.
declare module '*?no-inline&url' {
  const source: string
  export default source
}
