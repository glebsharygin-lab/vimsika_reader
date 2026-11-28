"""Open the main Viṃśikā shell with a private, same-origin dictionary PDF."""

import argparse
import gzip
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
from urllib.parse import urlsplit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path, help="The complete publisher PDF")
    parser.add_argument("--port", type=int, default=8768)
    args = parser.parse_args()
    source = args.pdf.resolve(strict=True)
    site = Path(__file__).resolve().parents[1]
    preview = (site / "index.html").read_text(encoding="utf-8").replace(
        '<html lang="en">', '<html lang="en" data-verpoorten-source="./__private_dictionary.pdf">', 1
    ).encode("utf-8")

    compressed_corpus = gzip.compress((site / "corpus.js").read_bytes(), compresslevel=3)

    class PreviewServer(ThreadingHTTPServer):
        request_queue_size = 32

    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, _format, *_args):
            pass

        def __init__(self, *items, **kwargs):
            super().__init__(*items, directory=str(site), **kwargs)

        def send_head(self):
            route = urlsplit(self.path).path
            if route == "/corpus.js" and "gzip" in self.headers.get("Accept-Encoding", ""):
                self.send_response(200)
                self.send_header("Content-Type", "text/javascript")
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Vary", "Accept-Encoding")
                self.send_header("Content-Length", str(len(compressed_corpus)))
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(compressed_corpus)
                return None
            if route == "/__private_dictionary.pdf":
                with source.open("rb") as pdf:
                    self.send_response(200)
                    self.send_header("Content-Type", "application/pdf")
                    self.send_header("Content-Length", str(source.stat().st_size))
                    self.send_header("Cache-Control", "private, no-store")
                    self.end_headers()
                    if self.command != "HEAD":
                        shutil.copyfileobj(pdf, self.wfile)
                return None
            if route in ("/", "/index.html", "/auth-config.js"):
                content = (b"window.VIMSIKA_AUTH_CONFIG={};" if route == "/auth-config.js" else preview)
                self.send_response(200)
                self.send_header("Content-Type", "application/javascript" if route.endswith(".js") else "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(content)))
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(content)
                return None
            return super().send_head()

    with PreviewServer(("127.0.0.1", args.port), Handler) as server:
        print(f"Viṃśikā Reader at http://127.0.0.1:{server.server_port}/", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
