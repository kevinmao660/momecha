#!/usr/bin/env python3
"""Serve the prototype with caching off, so a refresh always shows the latest files.
Also accepts POST /api/poses from the pose editor (editor.html) and writes mech/heron_poses.json.
usage: python3 serve.py [port]   (default 8000; listens on localhost only)"""
import functools, http.server, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
POSES = os.path.join(HERE, 'mech', 'heron_poses.json')


def valid_poses(d):
    """pose file format 2: 16 joint-angle poses, 16 baked kit poses, rig lengths"""
    if not isinstance(d, dict) or d.get('format') != 2: return False
    P, B = d.get('poses'), d.get('baked')
    if not (isinstance(P, list) and isinstance(B, list) and len(P) == len(B) == 16): return False
    if not isinstance(d.get('rig', {}).get('lengths'), dict): return False
    for a in P:
        if not (isinstance(a, dict) and all(k in a for k in ('height', 'waist', 'neck', 'legs', 'arms'))): return False
        if not all(s in a['legs'] and s in a['arms'] for s in ('R', 'L')): return False
    for q in B:
        if not (isinstance(q, dict) and all(k in q for k in ('hipY', 'near', 'far', 'armN', 'armF'))): return False
    return True


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_POST(self):
        if self.path != '/api/poses':
            self.send_error(404); return
        try:
            n = int(self.headers.get('Content-Length', 0))
            if n > 2_000_000: raise ValueError('too large')
            poses = json.loads(self.rfile.read(n))
            if not valid_poses(poses): raise ValueError('not a format-2 pose file with 16 poses')
        except Exception as e:
            self.send_error(400, str(e)); return
        tmp = POSES + '.tmp'
        with open(tmp, 'w') as f: json.dump(poses, f, indent=1)
        os.replace(tmp, POSES)                      # atomic: a failed save never leaves a half-written file
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers()
        self.wfile.write(b'{"ok":true}')


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
handler = functools.partial(Handler, directory=HERE)
print(f'momecha prototype on http://localhost:{port}  (pose editor: /editor.html)')
http.server.ThreadingHTTPServer(('127.0.0.1', port), handler).serve_forever()
