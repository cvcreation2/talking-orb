import { defineConfig, loadEnv } from 'vite';

declare const process: any;

export default defineConfig(({ mode }) => {
  // Load env file based on `mode` in the current working directory.
  // Set the third parameter to '' to load all env regardless of the `VITE_` prefix.
  const env = loadEnv(mode, (process as any).cwd(), '');
  return {
    define: {
      // Expose the API_KEY to the client-side code.
      // WARNING: This key will be visible in the browser sources.
      'process.env.API_KEY': JSON.stringify(env.API_KEY)
    },
    resolve: {
      alias: {
        // Map 'three/addons' to the correct path in node_modules
        'three/addons': 'three/examples/jsm'
      }
    },
    build: {
        target: 'es2020'
    }
  };
});
