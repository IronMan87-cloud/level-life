"""Check the local-only test release in WebKit with an iPhone 14 browser profile.
This checks browser behavior and layout, not iOS home screen installation.
"""
import json
import os
from pathlib import Path
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

URL = sys.argv[1]
parts = urlsplit(URL)
assert parts.scheme == 'https' and parts.hostname and not (parts.username or parts.password or parts.query or parts.fragment)
errors, requests = [], []
proxy = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')
with sync_playwright() as pw:
    with pw.webkit.launch(headless=True, executable_path=pw.webkit.executable_path,
                          proxy={"server": proxy} if proxy else None) as browser:
        context = browser.new_context(**pw.devices["iPhone 14"], locale="ru-RU", reduced_motion="reduce")
        page = context.new_page()
        page.set_default_timeout(12000)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.on("request", lambda req: requests.append((req.method, urlsplit(req.url).netloc)))
        response = page.goto(URL, timeout=60000)
        assert response.status == 200 and response.request.redirected_from is None and page.url == URL
        print("WebKit", browser.version, page.viewport_size, response.status, page.url)
        expect(page.locator('#heroLevel')).to_have_text('1')
        expect(page.locator('#launchMode')).to_have_text('Запуск в браузере')
        assert page.locator('#syncStatus').count() == 0
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        manifest = page.evaluate("""async () => {
            const url = document.querySelector('link[rel=manifest]').href
            const reply = await fetch(url, {redirect:'error', credentials:'omit'})
            const data = await reply.json()
            return [data.display, ...['id','scope','start_url'].map(k => new URL(data[k],url).href)]
        }""")
        print('Manifest', manifest)
        assert manifest == ['standalone', URL, URL, URL]
        sw = page.evaluate("""async () => {
            const ready = async () => {
                const r = await navigator.serviceWorker.ready
                if (!navigator.serviceWorker.controller) {
                    await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}))
                }
                return [r.scope, navigator.serviceWorker.controller.scriptURL]
            }
            return Promise.race([ready(), new Promise(resolve=>setTimeout(()=>resolve(null),30000))])
        }""")
        print("Service worker", sw, "errors", errors)
        assert sw == [URL, URL + 'sw.js']
        home = page.locator('#page-home')
        home.get_by_role('button', name='Создать цель').tap()
        dialog = page.get_by_role('dialog')
        dialog.locator('#goalTitle').fill('Прочитать две главы')
        dialog.get_by_role('button', name='Подобрать маршрут').tap()
        expect(dialog.locator('#guideTrack')).to_have_value('reading')
        dialog.get_by_role('button', name='Получить первый квест').tap()
        finish = home.get_by_role('button', name='Выполнить квест')
        finish.tap()

        def verify():
            expect(home.locator('.goal-stats')).to_contain_text('25%')
            expect(home.locator('#dayXP')).to_have_text('10')
            expect(finish).to_have_count(0)
            assert page.evaluate("JSON.parse(localStorage.getItem('level-life-v1')).activityXP") == 10
            assert not errors, errors

        verify()
        page.reload()
        verify()
        print("Quest and reload passed")
        assert page.evaluate("performance.getEntriesByType('navigation')[0].workerStart > 0")
        assert page.evaluate("""async () => {
            const cached = await caches.match(location.href)
            return cached?.ok && !cached.redirected && cached.url === location.href
        }""")
        if os.getenv('LEVEL_SCREENSHOTS'):
            path = Path(os.environ['LEVEL_SCREENSHOTS'])
            path.mkdir(parents=True, exist_ok=True)
            page.evaluate("document.fonts.ready.then(() => true)")
            page.screenshot(path=str(path / 'webkit-reload.png'), animations="disabled", scale="css")
        page.locator('.mast').get_by_role('button',name='Настройки').tap()
        expect(page.locator('#launchMode')).to_be_visible()
        with page.expect_download() as downloading:
            page.get_by_role('button',name='Экспорт резервной копии').tap()
        backup = downloading.value.path()
        assert json.loads(backup.read_text())['activityXP'] == 10
        with browser.new_context(**pw.devices["iPhone 14"]) as fresh:
            new_page = fresh.new_page()
            new_page.on("pageerror", lambda exc: errors.append(str(exc)))
            new_page.on("request", lambda req: requests.append((req.method, urlsplit(req.url).netloc)))
            new_page.goto(URL)
            expect(new_page.locator('#dayXP')).to_have_text('0')
            new_page.locator('.mast').get_by_role('button',name='Настройки').tap()
            new_page.locator('input[type=file]').set_input_files(backup)
            expect(new_page.locator('#toast')).to_contain_text('восстановлена')
            new_page.reload()
            expect(new_page.locator('.goal-stats')).to_contain_text('25%')
            expect(new_page.locator('#dayXP')).to_have_text('10')
        assert all(method == 'GET' and host in ('', parts.netloc) for method,host in requests), set(requests)
        assert not errors, errors
        print("Import in fresh browser profile passed. No external requests or JS errors.")
