import { defineConfig } from 'vite';
import { apiHandler } from './server/api.js';
import { createHub } from './server/p2p/hub.js';
import { attachBridge } from './server/p2p/bridge.js';

const api = () => {
  // No return value: Vite would call it as a later hook.
  const mount = (server) => {
    const hub = createHub(); // no networking until a direct room is used
    server.middlewares.use(apiHandler(undefined, hub));
    attachBridge(server.httpServer, hub);
  };
  return { name: 'flowloom-api', configureServer: mount, configurePreviewServer: mount };
};

export default defineConfig({ plugins: [api()] });
