declare module "*.glb" {
  const bytes: Uint8Array;
  export default bytes;
}

declare module "*.woff2" {
  const dataUrl: string;
  export default dataUrl;
}
