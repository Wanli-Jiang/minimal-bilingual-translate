"""HTTPS stand-in for docs.google.com; the test maps that host to 127.0.0.1:<port>.
/document/.../mobilebasic -> the document as plain HTML
any other path            -> an editor whose text is drawn on a canvas, like Google Docs
usage: python3 mock_docs.py <port> <cert.pem> <key.pem>"""
import ssl, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

EDITOR = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Plan - Google Docs</title></head>
<body><canvas id="c" width="800" height="200"></canvas>
<script>document.getElementById("c").getContext("2d").fillText("Quarterly plan for the lighthouse museum", 10, 50);</script>
</body></html>"""
BASIC = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Plan</title></head>
<body><h1>Quarterly plan for the lighthouse museum</h1>
<p id="p1">The museum will open a new gallery about lens makers in spring.</p></body></html>"""

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def do_GET(self):
        body = (BASIC if self.path.split("?")[0].endswith("/mobilebasic") else EDITOR).encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

server = ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(sys.argv[2], sys.argv[3])
server.socket = context.wrap_socket(server.socket, server_side=True)
server.serve_forever()
