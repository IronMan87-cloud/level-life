"""Fresh-profile UI path and responsive checks. No starting data or server account."""
import json
import os
from datetime import datetime
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

URL = os.getenv("LEVEL_TEST_URL", "http://127.0.0.1:8765/")
SHOTS = os.getenv("LEVEL_SCREENSHOTS")
START = datetime.fromisoformat("2026-03-04T17:00:00+00:00")
TITLE = "Подготовиться к забегу"
QUEST = "Пробежать 2 км"
DAY = 24 * 60 * 60 * 1000


def run(browser, width, height, name):
    ctx = browser.new_context(viewport={"width": width, "height": height}, locale="ru-RU",
                              timezone_id="America/New_York", is_mobile=width < 700, has_touch=width < 700)
    ctx.route("https://cdn.jsdelivr.net/**", lambda route: route.abort())
    ctx.route("https://*.supabase.co/**", lambda route: route.abort())
    page = ctx.new_page()
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.clock.install(time=START)

    def click(label, scope=page):
        button = scope.get_by_role("button", name=label, exact=True)
        if width < 700:
            button.tap()
        else:
            button.click()

    def snap(stage):
        page.evaluate("document.fonts.ready")
        page.mouse.move(0, 0)
        page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
        page.wait_for_timeout(650)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), stage
        if SHOTS:
            Path(SHOTS).mkdir(exist_ok=True, parents=True)
            page.screenshot(path=f"{SHOTS}/{name}-{stage}.png", animations="disabled")

    def snapshot():
        return json.loads(page.evaluate("localStorage.getItem('level-life-v1')"))

    page.goto(URL)
    expect(page.locator(".origin")).to_have_count(3)
    assert page.evaluate("!db.goals.length && !db.tasks.length && !db.activityXP")
    snap("start")
    dialog = page.get_by_role("dialog")
    nav = page.get_by_role("navigation")
    home = page.locator("#page-home")
    click("Квесты", nav)
    expect(page.get_by_text("Пока нет квестов")).to_be_visible()
    click("Создать цель")
    click("Закрыть")
    click("Цели", nav)
    expect(page.get_by_text("Пока нет целей.", exact=False)).to_be_visible()
    click("Сегодня", nav)
    for i, count in enumerate([14, 21, 7]):
        page.locator("#adventure .origin").nth(i).click()
        if count == 21:
            expect(page.locator("#goalCount")).to_have_value(str(count))
        else:
            expect(dialog.get_by_role("button", name=str(count))).to_have_attribute("aria-pressed", "true")
        click("Закрыть")
    click("Звук наград")
    expect(page.locator("#soundQuick")).to_have_attribute("aria-pressed", "true")
    click("Звук наград")
    click("Изменить имя")
    page.locator("#nickname").fill("Север")
    click("Сохранить", dialog)
    click("Создать цель", home)
    click("Создать цель", dialog)
    expect(page.locator("#goalError")).to_contain_text("название")
    page.locator("#goalTitle").fill(TITLE)
    click("Создать цель", dialog)
    expect(page.locator("#goalError")).to_contain_text("квест")
    page.locator("#goalQuest").fill(QUEST)
    page.locator("#goalCount").fill("0")
    click("Создать цель", dialog)
    expect(page.locator("#goalError")).to_contain_text("365")
    for n in [30, 7, 14]:
        click(str(n), dialog)
        expect(dialog.get_by_role("button", name=str(n), exact=True)).to_have_attribute("aria-pressed", "true")
        expect(page.locator("#goalError")).to_be_empty()
    snap("form")
    click("Создать цель", dialog)
    expect(home.get_by_text(QUEST)).to_be_visible()
    assert len(snapshot()["tasks"]) == 1
    snap("quest")
    page.wait_for_function("navigator.serviceWorker.controller")
    # Both tabs see the same daily quest. A double click in one must lock the other.
    tab = ctx.new_page()
    tab.on("pageerror", lambda e: errors.append(str(e)))
    tab.goto(URL)
    expect(tab.locator(".focus-quest")).to_contain_text(QUEST)
    ctx.set_offline(True)
    # Dispatch twice before the browser can paint the next state.
    page.locator(".focus-quest button").evaluate("btn=>{btn.click();btn.click()}")
    expect(home.locator(".focus-quest")).to_contain_text("Квест выполнен")
    expect(tab.locator("#dayXP")).to_have_text("10")
    assert snapshot()["activityXP"] == 10
    expect(tab.locator(".focus-quest button")).to_have_count(0)
    tab.close()
    page.reload()
    expect(page.locator("#heroName")).to_have_text("Север")
    expect(page.locator("#dayXP")).to_have_text("10")
    expect(home.locator(".goal-stats")).to_contain_text("7%")
    expect(page.locator("#deviceNotice")).to_contain_text("Без сети")
    ctx.set_offline(False)
    click("Все цели", home)
    click("Создать цель", page.locator("#page-goals"))
    page.locator("#goalTitle").fill(TITLE)
    page.locator("#goalQuest").fill(QUEST)
    click("Создать цель", dialog)
    expect(page.locator("#goalError")).to_contain_text("уже есть")
    click("Закрыть")
    click("К квесту дня")
    click("Квесты", nav)
    expect(page.get_by_role("button", name=QUEST)).to_be_disabled()
    click("Сегодня", nav)

    # Advance only the browser clock. Cross a DST boundary, with all XP earned in the UI.
    for day in range(2, 15):
        page.clock.fast_forward(DAY)
        expect(page.locator("#dayXP")).to_have_text("0")
        expect(home.locator(".focus-quest")).to_contain_text(QUEST)
        if day == 5:
            snap("return")
        click("Выполнить квест")
        expect(page.locator("#dayXP")).to_have_text("10")
        expect(page.locator("#statStreak")).to_have_text(str(day))
        data = snapshot()
        assert len(data["tasks"]) == day
        assert data["activityXP"] == day * 10
        assert data["goals"][0]["progress"] == round(day * 100 / 14)
        if day == 5:
            snap("reward")
        if day == 10:
            expect(page.locator("#rewardNote")).to_contain_text("Уровень 2")
            expect(page.locator("#heroLevel")).to_have_text("2")
            snap("level")
    expect(home.locator(".focus-quest")).to_contain_text("Цель достигнута")
    expect(home.locator(".goal-stats")).to_contain_text("100%")
    page.clock.fast_forward(DAY)
    page.reload()
    expect(page.locator("#heroLevel")).to_have_text("2")
    expect(page.locator("#xpLabel")).to_contain_text("40 / 100 XP")
    expect(home.locator(".focus-quest")).to_contain_text("Цель достигнута")
    assert len(snapshot()["tasks"]) == 14
    snap("finish")
    click("Новая цель")
    click("Закрыть")
    click("Персонаж", nav)
    expect(page.locator("#totalXP")).to_have_text("140")
    click("＋ Навык")
    click("Закрыть")
    click("Ещё", nav)
    click("Настройки", page.locator(".mast"))
    expect(page.locator("#syncStatus")).to_contain_text("недоступно")
    with page.expect_download() as downloading:
        click("Экспорт резервной копии")
    backup = downloading.value.path()
    assert json.loads(backup.read_text())["activityXP"] == 140
    page.once("dialog", lambda d: d.accept())
    page.locator("input[type=file]").set_input_files(backup)
    expect(page.locator("#toast")).to_contain_text("восстановлена")
    click("LEVEL — на главную")
    assert snapshot()["goals"][0]["progress"] == 100
    assert not errors, errors
    ctx.close()
    print(f"{name} passed, 14 UI completions, 140 XP, level 2, 100%")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("LEVEL_CHROMIUM", "/usr/bin/chromium"),
                                 args=["--no-sandbox"])
    run(browser, 1440, 900, "desktop")
    run(browser, 390, 844, "mobile")
    browser.close()
