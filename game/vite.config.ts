// Dev server and build for the game, the mech editor and the live-3D spike.
// `npm run dev` replaces the old serve.py: caching is off, so a refresh always loads the latest files,
// and POST /api/poses (the editor's Save) writes public/mech/heron_poses.json.
import {defineConfig, type Plugin} from 'vite';
import {resolve} from 'node:path';
import {renameSync, writeFileSync} from 'node:fs';

const POSES = resolve(import.meta.dirname, 'public/mech/heron_poses.json');

// pose file format 2: 16 joint-angle poses, 16 baked kit poses, rig lengths
function validPoses(d: any): boolean {
  if (!d || typeof d !== 'object' || d.format !== 2) return false;
  const P = d.poses, B = d.baked;
  if (!(Array.isArray(P) && Array.isArray(B) && P.length === 16 && B.length === 16)) return false;
  if (!d.rig || typeof d.rig.lengths !== 'object' || d.rig.lengths === null) return false;
  for (const a of P) {
    if (!a || typeof a !== 'object' || !['height', 'waist', 'neck', 'legs', 'arms'].every(k => k in a)) return false;
    if (!['R', 'L'].every(s => a.legs && s in a.legs && a.arms && s in a.arms)) return false;
  }
  for (const q of B) if (!q || typeof q !== 'object' || !['hipY', 'near', 'far', 'armN', 'armF'].every(k => k in q)) return false;
  return true;
}

function devApi(): Plugin {
  return {
    name: 'momecha-dev-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        res.setHeader('Cache-Control', 'no-store');
        if (req.url !== '/api/poses') return next();
        if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
        const chunks: Buffer[] = []; let size = 0;
        req.on('data', (c: Buffer) => { size += c.length; if (size <= 2_000_000) chunks.push(c); });
        req.on('end', () => {
          try {
            if (size > 2_000_000) throw new Error('too large');
            const poses = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (!validPoses(poses)) throw new Error('not a format-2 pose file with 16 poses');
            const tmp = POSES + '.tmp';
            writeFileSync(tmp, JSON.stringify(poses, null, 1));
            renameSync(tmp, POSES);                 // atomic: a failed save never leaves a half-written file
            res.setHeader('Content-Type', 'application/json'); res.end('{"ok":true}');
          } catch (e) {
            res.statusCode = 400; res.end(String((e as Error).message));
          }
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [devApi()],
  server: {
    port: 8000,
    host: '127.0.0.1',
    // the editor saves into public/mech; don't reload open pages when it does
    watch: {ignored: ['**/public/mech/**']},
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        editor: resolve(import.meta.dirname, 'editor.html'),
        spike3d: resolve(import.meta.dirname, 'spike3d.html'),
      },
    },
  },
});
