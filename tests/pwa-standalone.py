"""Install and start LEVEL 4.1 via Chromium CDP, then cold-start the actual PWA offline.

Usage: python tests/pwa-standalone.py https://test.example.org/
Requires a local Chromium with CDP PWA support and Playwright for Python.
This is Chromium on Linux, not Safari. Optional --viewport 390x844 only sets CSS dimensions.
"""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from time import monotonic
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent
STANDALONE = "matchMedia('(display-mode: standalone)').matches"


def isolated_home(base, https):
    for key in ("HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME", "XDG_RUNTIME_DIR", "TMPDIR"):
        directory = base / key
        directory.mkdir(mode=0o700)
        os.environ[key] = str(directory)
    # Chromium uses NSS. Only inherit locally installed CA certificates that the
    # machine already trusts. No user profile, existing NSS keys or cookies are used.
    if not (https and shutil.which("certutil") and shutil.which("openssl")):
        return
    nss = base / "HOME/.pki/nssdb"
    nss.mkdir(parents=True)
    (base / "XDG_DATA_HOME/pki").symlink_to(nss.parent, target_is_directory=True)
    command = ["certutil", "-d", "sql:" + str(nss)]
    subprocess.run(command + ["-N", "--empty-password"], check=True)
    for cert in Path("/usr/local/share/ca-certificates").glob("*.crt"):
        verified = subprocess.run(["openssl", "verify", "-CAfile", "/etc/ssl/certs/ca-certificates.crt", cert],
                                  capture_output=True)
        if verified.returncode == 0:
            subprocess.run(command + ["-A", "-n", cert.stem, "-t", "C,,", "-i", cert], check=True)


def open_context(pw, base, url, errors, offline=False):
    executable = os.getenv("LEVEL_CHROMIUM", "/usr/bin/chromium")
    proxy = os.getenv("HTTPS_PROXY") or os.getenv("https_proxy")
    ctx = pw.chromium.launch_persistent_context(
        str(base / "profile"), executable_path=executable, headless=True,
        no_viewport=True, offline=offline, reduced_motion="reduce",
        proxy={"server": proxy} if proxy and url.scheme == "https" else None,
    )
    ctx.set_default_timeout(20000)
    ctx.on("weberror", lambda error: errors.append(str(error.error)))

    def only_read_level(route):
        endpoint = urlsplit(route.request.url)
        if (endpoint.scheme, endpoint.netloc) == (url.scheme, url.netloc) and route.request.method == "GET":
            route.continue_()
        else:
            route.abort()

    ctx.route("**/*", only_read_level)
    return ctx


def wait_for_controller(page):
    page.evaluate("""() => new Promise((resolve, reject) => {
        const service = navigator.serviceWorker;
        if (service?.controller) return resolve(true);
        const timer = setTimeout(() => reject(new Error("Service worker did not claim this page")), 45000);
        service.addEventListener("controllerchange", () => {
            if (!service.controller) return;
            clearTimeout(timer);
            resolve(true);
        });
    })""")


def verify_mode(page, expected, path):
    mode = page.locator("#launchMode")
    page.get_by_role("button", name="Настройки", exact=True).click()
    expect(mode).to_be_visible()
    expect(mode).to_have_text(expected)
    text = mode.inner_text()
    screenshot(page, path)
    page.locator(".nav [data-page=home]").click()
    expect(page.locator("#page-home")).to_be_visible()
    return text


def launch(ctx, original_tab, manifest, viewport):
    cdp = ctx.new_cdp_session(original_tab)
    with ctx.expect_page() as launched:
        app_id = cdp.send("PWA.launch", {"manifestId": manifest["id"]})["targetId"]
    app = launched.value
    if viewport:
        app.set_viewport_size(viewport)
    app.wait_for_url(manifest["startUrl"])
    deadline = monotonic() + 10
    while not app.evaluate(STANDALONE):
        if monotonic() >= deadline:
            raise AssertionError("Chromium launched the app outside standalone mode")
        app.wait_for_timeout(100)
    wait_for_controller(app)
    app.evaluate("document.fonts.ready.then(() => true)")
    expect(app.locator("#heroLevel")).to_be_visible()
    assert not original_tab.evaluate(STANDALONE)
    app_cdp = ctx.new_cdp_session(app)
    # PWA.launch returns a tab target; Playwright exposes its child page target.
    installed_window = cdp.send("Browser.getWindowForTarget", {"targetId": app_id})["windowId"]
    assert installed_window == app_cdp.send("Browser.getWindowForTarget")["windowId"]
    assert installed_window != cdp.send("Browser.getWindowForTarget")["windowId"]
    return app


def summary(page):
    return page.evaluate("""async () => ({
        displayModeStandalone: matchMedia('(display-mode: standalone)').matches,
        online: navigator.onLine, sw: navigator.serviceWorker.controller?.scriptURL,
        workerStart: performance.getEntriesByType('navigation')[0].workerStart,
        caches: await caches.keys(), cssWidth: innerWidth, cssHeight: innerHeight,
        overflow: document.documentElement.scrollWidth > innerWidth,
        totalXP: db.activityXP, goalProgress: db.goals[0]?.progress, completed: db.tasks.filter(t => t.done).length
    })""")


def screenshot(page, path, *, bottom=False):
    # A full-page capture can place the fixed mobile nav across the progress bar.
    page.mouse.move(1, 1)
    page.evaluate("bottom => window.scrollTo(0, bottom ? document.body.scrollHeight : 0)", bottom)
    page.screenshot(path=str(path), animations="disabled")


def test(args, url, base, output):
    viewport = None
    if args.viewport:
        width, height = (int(s) for s in args.viewport.lower().split("x"))
        viewport = {"width": width, "height": height}
    isolated_home(base, url.scheme == "https")
    errors = []
    result = {"platform": "Chromium Linux", "url": args.url, "browserErrors": errors}
    with sync_playwright() as pw:
        ctx = open_context(pw, base, url, errors)
        try:
            result["version"] = ctx.browser.version
            tab = ctx.pages[0]
            if viewport:
                tab.set_viewport_size(viewport)
            response = tab.goto(args.url, timeout=60000)
            assert response and response.ok, "LEVEL did not load"
            wait_for_controller(tab)
            cdp = ctx.new_cdp_session(tab)
            info = cdp.send("Page.getAppManifest")
            manifest = info["manifest"]
            install_errors = cdp.send("Page.getInstallabilityErrors")["installabilityErrors"]
            result.update(manifest=manifest, installabilityErrors=install_errors, tabStandalone=tab.evaluate(STANDALONE))
            assert not install_errors and manifest["display"] == "kStandalone"
            assert response.request.redirected_from is None and tab.url == args.url
            assert manifest["id"] == manifest["scope"] == manifest["startUrl"] == args.url
            assert not result["tabStandalone"]
            result["tabIndicator"] = verify_mode(tab, "Запуск в браузере", output / "tab-mode.png")
            app = {"manifestId": manifest["id"]}
            cdp.send("PWA.install", {**app, "installUrlOrBundleUrl": tab.url})
            result["osAppState"] = cdp.send("PWA.getOsAppState", app)
            # Ask Chromium to open the installed app in its own window, not as a tab.
            cdp.send("PWA.changeAppUserSettings", {**app, "displayMode": "standalone"})
            page = launch(ctx, tab, manifest, viewport)
            result["launch"] = summary(page)
            assert result["launch"]["online"] and not result["launch"]["overflow"]
            result["launch"]["modeIndicator"] = verify_mode(
                page, "Запуск в режиме приложения", output / "standalone-mode.png")
            home = page.locator("#page-home")
            home.get_by_role("button", name="Создать цель").click()
            dialog = page.get_by_role("dialog")
            dialog.locator("#goalTitle").fill("Прочитать две главы")
            dialog.get_by_role("button", name="Подобрать маршрут").click()
            expect(dialog.locator("#guideTrack")).to_have_value("reading")
            dialog.get_by_role("button", name="Получить первый квест").click()
            finish = home.get_by_role("button", name="Выполнить квест")
            expect(finish).to_be_visible()
            screenshot(page, output / "quest.png")
            finish.click()
            expect(home.locator(".goal-stats")).to_contain_text("25%")
            expect(home.locator("#dayXP")).to_have_text("10")
            expect(finish).to_have_count(0)
            result["completed"] = summary(page)
            assert result["completed"]["totalXP"] == 10 and result["completed"]["completed"] == 1
            page.close()
            tab.goto("about:blank")
        finally:
            ctx.close()

        # The whole Chromium process was closed. Reuse just the isolated profile
        # and call PWA.launch from a blank tab without first visiting the site.
        ctx = open_context(pw, base, url, errors, offline=True)
        try:
            assert all(p.url == "about:blank" for p in ctx.pages), "Unexpected restored tab"
            tab = ctx.pages[0]
            page = launch(ctx, tab, manifest, viewport)
            expect(page.locator("#deviceNotice")).to_contain_text("Без сети")
            expect(page.locator("#page-home .goal-stats")).to_contain_text("25%")
            expect(page.locator("#dayXP")).to_have_text("10")
            expect(page.get_by_role("button", name="Выполнить квест")).to_have_count(0)
            state = result["coldOfflineLaunch"] = summary(page)
            assert not state["online"] and state["workerStart"] > 0 and not state["overflow"]
            assert state["goalProgress"] == 25 and state["totalXP"] == 10 and state["completed"] == 1
            screenshot(page, output / "offline.png")
            screenshot(page, output / "offline-progress.png", bottom=True)
            state["modeIndicator"] = verify_mode(
                page, "Запуск в режиме приложения", output / "offline-mode.png")
            page.close()
            ctx.new_cdp_session(tab).send("PWA.uninstall", app)
        finally:
            ctx.close()
    assert not errors, errors
    raw = json.dumps(result, indent=2, ensure_ascii=False)
    (output / "result.json").write_text(raw + "\n")
    print(raw)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("--viewport", help="Optional CSS viewport, e.g. 390x844")
    parser.add_argument("--output", default="report", help="New or existing directory next to this script")
    args = parser.parse_args()
    url = urlsplit(args.url)
    if (url.scheme != "https" and not (url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1"))) or \
       not url.hostname or url.username or url.password or url.query or url.fragment:
        parser.error("Use a plain HTTPS or HTTP loopback LEVEL URL without credentials or parameters")
    output = (ROOT / args.output).resolve()
    if output.parent != ROOT:
        parser.error("Provide a single folder name for output")
    output.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix="level-cdp-") as folder:
        test(args, url, Path(folder), output)
