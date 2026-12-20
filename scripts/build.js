import { build } from 'esbuild'

await build({
  entryPoints: ['src/client.js'],
  outfile: 'client.js',
  bundle: true,
  format: 'cjs',
  target: 'es2022',
  external: ['react'],
  loader: { '.css': 'text' },
  charset: 'utf8',
  banner: { js: 'window.__ModuleLoader__.load({ id: "@chuanqq/dsh-next-prompt", factory(require) { const module = { exports: {} };' },
  footer: { js: 'return module.exports; } });' },
})
