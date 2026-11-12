declare module '*.typerion.md?raw' {
  const source: string;
  export default source;
}

declare module '*.build.json?raw' {
  const build: string;
  export default build;
}
