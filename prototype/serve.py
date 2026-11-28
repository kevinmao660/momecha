#!/usr/bin/env python3
"""Serve the prototype with caching off, so a refresh always shows the latest files.
usage: python3 serve.py [port]   (default 8000)"""
import functools, http.server, os, sys

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
handler = functools.partial(NoCache, directory=os.path.dirname(os.path.abspath(__file__)))
print(f'momecha prototype on http://localhost:{port}')
http.server.ThreadingHTTPServer(('', port), handler).serve_forever()
