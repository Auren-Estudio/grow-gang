import { defineConfig, type Plugin } from 'vite';
// @ts-expect-error a plain .mjs tool, shared with `npm run serve`
import { createMockRgs } from './tools/mock-rgs.mjs';

/** `npm run dev` answers the RGS routes itself, with the rounds of math/publish/. */
function mockRgs(): Plugin {
  return {
    name: 'mock-rgs',
    configureServer(server) {
      const rgs = createMockRgs(new URL('./math/publish/', import.meta.url));
      server.middlewares.use((req, res, next) => {
        void rgs(req, res).then((done: boolean) => {
          if (!done) next();
        });
      });
    },
  };
}

export default defineConfig({
  // Stake Engine serves the game from a folder (/<game>/v<version>/): every path must be relative.
  base: './',
  plugins: [mockRgs()],
  build: { target: 'es2020', assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
  // Vandal's Game mode opens the game at this address: the port is part of the link (projects/grow_slot/game.json).
  server: { port: 5182, strictPort: true },
});
