/**
 * Ambient types for the pure-JS `lzma` package (LZMA-JS, MIT).
 *
 * The package ships no declarations; this keeps the import static and
 * compile-safe for `bun build --compile` (a `createRequire` call would be
 * a runtime resolution the bundler cannot always prove).
 *
 * `decompress` called with a single argument runs synchronously and
 * returns the decoded bytes — or a UTF-8 string when the payload is valid
 * UTF-8 (handled by the caller).
 */
declare module 'lzma' {
  interface LzmaModule {
    decompress(data: Uint8Array): Uint8Array | number[] | string;
  }
  const lzma: LzmaModule;
  export default lzma;
}
