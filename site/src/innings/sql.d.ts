declare module 'sql.js/dist/sql-wasm-browser.js' {
  interface Statement { bind(args: (string | number)[]): boolean; step(): boolean; getAsObject(): unknown; free(): void }
  const init: (o: { locateFile: (name: string) => string }) => Promise<{ Database: new (data: Uint8Array) => { prepare(sql: string): Statement } }>;
  export default init;
}
