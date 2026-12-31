"""HTTPS stand-in for docs.google.com; the test maps that host to 127.0.0.1:<port>.
/document/.../export?format=html -> rich exported HTML (with monospace code + XSS payload to verify sanitizer);
                                    returns 403 for doc IDs starting with NOEXPORT (exercises /mobilebasic fallback)
/document/.../mobilebasic        -> read-only plain HTML fallback
any other path                   -> an editor whose text is drawn on a canvas, like Google Docs
usage: python3 mock_docs.py <port> <cert.pem> <key.pem>"""
import ssl, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

EDITOR = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Plan - Google Docs</title></head>
<body><canvas id="c" width="800" height="200"></canvas>
<script>document.getElementById("c").getContext("2d").fillText("Quarterly plan for the lighthouse museum", 10, 50);</script>
</body></html>"""

EXPORT_HTML_V1 = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Plan - Google Docs</title>
<style>
  body { max-width: 468pt; padding: 72pt; background-color: #ffffff; }
  .mono-block { font-family: "Consolas", monospace; white-space: pre; }
  .mono-inline { font-family: "Courier New", monospace; }
</style></head>
<body>
  <h1 id="h-main">Quarterly plan for the lighthouse museum</h1>
  <p id="p1">The museum will open a new gallery about lens makers in spring.</p>
  <p id="p-inline">Run <span class="mono-inline">gdocs_sync --dry-run</span> before publishing.</p>
  <p id="p-code"><span class="mono-block">def sync_gallery(items):\n    return len(items)</span></p>
  <h2 id="h-next">Budget and staffing</h2>
  <p id="p2">Curators will catalogue historic Fresnel optics throughout May.</p>
  <a id="bad-link" href="javascript:alert(1)">Unsafe link</a>
  <script>window.__xss = true;</script>
</body></html>"""

EXPORT_HTML_V2 = EXPORT_HTML_V1.replace(
    "The museum will open a new gallery about lens makers in spring.",
    "Updated draft: the gallery opens in early summer with restored lenses.",
)

BASIC = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Plan</title></head>
<body><h1>Quarterly plan for the lighthouse museum</h1>
<p id="p1">Fallback mobilebasic text for documents with export disabled.</p></body></html>"""

export_hits = 0

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def send_html(self, status, body):
        data = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        global export_hits
        path, _, query = self.path.partition("?")
        if path.endswith("/export") and "format=html" in query:
            if "/d/NOEXPORT" in path:
                return self.send_html(403, "<html><body>Export disabled by policy</body></html>")
            export_hits += 1
            return self.send_html(200, EXPORT_HTML_V1 if export_hits == 1 else EXPORT_HTML_V2)
        if path.endswith("/mobilebasic"):
            return self.send_html(200, BASIC)
        return self.send_html(200, EDITOR)

server = ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(sys.argv[2], sys.argv[3])
server.socket = context.wrap_socket(server.socket, server_side=True)
server.serve_forever()
