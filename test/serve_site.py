"""Static server for test/site. A ?csp=sandbox query adds a Content-Security-Policy sandbox header,
the way some file viewers isolate the HTML they serve (the page then has an opaque origin).
usage: python3 serve_site.py <port> <dir>"""
import functools, sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

class H(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

    def end_headers(self):
        if self.path.endswith("?csp=sandbox"):
            self.send_header("Content-Security-Policy", "sandbox allow-scripts")
        super().end_headers()

ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), functools.partial(H, directory=sys.argv[2])).serve_forever()
