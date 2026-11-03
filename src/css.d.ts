// Stylesheets are bundled as text (esbuild loader) and injected at runtime.
declare module '*.css' {
  const text: string;
  export default text;
}
