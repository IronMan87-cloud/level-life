"""Run against the sanitized iPhone build. New browser profiles only, no network identities."""
import json
import os
from datetime import datetime
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
URL = os.getenv("LEVEL_TEST_URL","http://127.0.0.1:8765/")
DAY = 24 * 60 * 60 * 1000

def run(browser, w, h):
    ctx = browser.new_context(viewport={"width":w,"height":h},is_mobile=w<700,has_touch=w<700,locale="ru-RU",timezone_id="Europe/Moscow")
    p=ctx.new_page()
    errors=[]
    p.on("pageerror",lambda e: errors.append(str(e)))
    p.clock.install(time=datetime.fromisoformat("2026-03-04T10:00:00+00:00"))
    p.goto(URL)
    home=p.locator("#page-home")
    def click(label,scope=home):
        scope.get_by_role("button",name=label,exact=True).click()
    def data():
        return json.loads(p.evaluate("localStorage.getItem('level-life-v1')"))
    def fits():
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    expect(home.locator(".origin")).to_have_count(3)
    click("Создать цель"); dialog=p.get_by_role("dialog")
    click("Подобрать маршрут",dialog)
    expect(dialog.locator("#goalError")).to_contain_text("название")
    dialog.locator("#goalTitle").fill("Заговорить на английском")
    click("Подобрать маршрут",dialog)
    expect(dialog.locator("#guideTrack")).to_have_value("english")
    dialog.locator("#guideTime").select_option("10")
    assert not p.locator("#goalQuest").count()
    click("Получить первый квест",dialog)
    expect(home.locator(".coach-steps")).to_contain_text("Hi, I’m")
    expect(home.locator(".coach-done")).to_contain_text("Готово, когда:")
    for action,steps in [("Сделать проще",1),("Вернуть полную версию",2)]:
        click(action);expect(home.locator(".coach-steps li")).to_have_count(steps)
    fits()
    p.wait_for_function("navigator.serviceWorker.controller")
    tab=ctx.new_page();tab.goto(URL)
    ctx.set_offline(True)
    home.locator('[data-action="finish"]').evaluate("b=>{b.click();b.click()}")
    expect(tab.locator("#dayXP")).to_have_text("10")
    assert data()["activityXP"]==10
    tab.close()
    click("Было сложно")
    p.reload();expect(home.locator(".guide-feedback")).to_contain_text("короткая версия")
    expect(p.locator("#deviceNotice")).to_contain_text("Без сети")
    titles=[data()["tasks"][0]["title"]]
    for day in range(2,5):
        p.clock.fast_forward(DAY)
        expect(home.locator('[data-action="finish"]')).to_be_visible()
        if day==2:expect(home.locator(".coach-steps li")).to_have_count(1)
        titles.append(data()["tasks"][-1]["title"])
        click("Выполнить квест")
        expect(home.locator(".goal-stats")).to_contain_text(str(day*25)+"%")
    assert len(set(titles))==4
    expect(home.locator(".focus-quest")).to_contain_text("Стартовый маршрут пройден")
    assert data()["activityXP"]==40
    ctx.set_offline(False)
    click("Новая цель");dialog.locator("#goalTitle").fill("Сплести корзину")
    click("Подобрать маршрут",dialog)
    expect(dialog.locator("#guideTrack")).to_have_value("")
    dialog.locator("#guideTrack").select_option("skill")
    click("Получить первый квест",dialog)
    expect(home.locator(".coach-steps")).to_contain_text("Сплести корзину")
    p.locator(".mast").get_by_role("button",name="Настройки").click()
    with p.expect_download() as downloading:
        p.get_by_role("button",name="Экспорт резервной копии").click()
    backup=Path(downloading.value.path())
    assert json.loads(backup.read_text())["activityXP"]==40
    p.once("dialog",lambda d:d.accept())
    p.locator("input[type=file]").set_input_files(backup)
    expect(p.locator("#toast")).to_contain_text("восстановлена")
    assert not errors, errors
    fits();ctx.close()
    print(f"{w}x{h}: guided form, 4 distinct quests, shorter/longer, 2 tabs, reload, offline, 40 XP, export/import")

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("LEVEL_CHROMIUM","/usr/bin/chromium"),args=["--no-sandbox"])
    for size in [(1440,900),(390,844)]:run(browser,*size)
    browser.close()
