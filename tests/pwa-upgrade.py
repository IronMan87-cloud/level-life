"""Exercise the service-worker update lifecycle in Chromium on a private local origin."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import re
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CACHE = re.search(r"level-shell-v\d+", (ROOT / "sw.js").read_text()).group()
TITLE = "LEVEL — личная RPG"
OLD_TITLE = "LEVEL — предыдущая версия"


class FixtureHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.server.old and self.path.split("?", 1)[0] in ("/", "/index.html", "/sw.js"):
            worker = self.path.startswith("/sw.js")
            name = "sw.js" if worker else "index.html"
            source = (ROOT / name).read_text()
            source = source.replace(CACHE, "level-shell-fixture") if worker else source.replace(
                f"<title>{TITLE}</title>", f"<title>{OLD_TITLE}</title>"
            )
            body = source.encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript" if worker else "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            super().do_GET()


with ThreadingHTTPServer(("127.0.0.1", 0), partial(FixtureHandler, directory=ROOT)) as server:
    server.old = True
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f"http://127.0.0.1:{server.server_port}/"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.getenv("LEVEL_CHROMIUM", "/usr/bin/chromium"), args=["--no-sandbox"]
        )
        context = browser.new_context()
        context.route("https://cdn.jsdelivr.net/**", lambda route: route.abort())
        page = context.new_page()
        page.goto(url)
        expect(page).to_have_title(OLD_TITLE)
        page.wait_for_function("navigator.serviceWorker.controller")
        page.evaluate("""async () => {
          await caches.open('unrelated-test-cache');
          await caches.open('level-shell-fixture:' + location.origin + '/another-app/');
          const state = JSON.parse(localStorage.getItem('level-life-v1') || JSON.stringify(db));
          state.upgradeFixture = 'retained';
          localStorage.setItem('level-life-v1', JSON.stringify(state));
        }""")
        server.old = False
        page.evaluate("""async () => {
          window.fixtureRegistration = await navigator.serviceWorker.ready;
          await window.fixtureRegistration.update();
        }""")
        page.wait_for_function("window.fixtureRegistration.waiting?.state === 'installed'")
        expect(page).to_have_title(OLD_TITLE)
        page.close()
        updated = context.new_page()
        updated.goto(url)
        expect(updated).to_have_title(TITLE)
        assert updated.evaluate("db.upgradeFixture") == "retained"
        keys = updated.evaluate("caches.keys()")
        assert "level-shell-fixture:" + url not in keys and CACHE + ":" + url in keys
        assert "level-shell-fixture:" + url + "another-app/" in keys
        assert "unrelated-test-cache" in keys
        assert updated.evaluate("performance.getEntriesByType('navigation')[0].type") == "navigate"
        context.set_offline(True)
        updated.reload()
        expect(updated).to_have_title(TITLE)
        updated.goto(url + 'index.html?from=homescreen')
        expect(updated).to_have_title(TITLE)
        assert updated.evaluate("db.upgradeFixture") == "retained"
        assert updated.evaluate("JSON.parse(localStorage.getItem('level-life-v1')).upgradeFixture") == "retained"
        browser.close()
    server.shutdown()
print("PWA replacement, cache isolation and data retention passed")
