"""Exercise legacy LEVEL saves in isolated Chromium contexts. No live cloud writes."""
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime
import json
import os
import re
from urllib.parse import urlsplit

from playwright.async_api import async_playwright, expect

URL = os.getenv("LEVEL_TEST_URL", "http://127.0.0.1:8765/")
CHROMIUM = os.getenv("LEVEL_CHROMIUM", "/usr/bin/chromium")
KEY = "level-life-v1"
NOW = datetime.fromisoformat("2026-11-18T12:00:00+00:00")
DAY = NOW.date().isoformat()


def legacy_snapshot(second_title="Прочитать главу"):
    # No starterApplied or goalPlanVersion in early backups.
    return json.dumps({
        "activityXP": 90,
        "tasks": [
            {"id": "a", "title": "Прочитать главу", "date": DAY, "done": False},
            {"id": "b", "title": second_title, "date": DAY, "done": False},
        ],
        "goals": [{"id": "g", "title": "Основы музыки", "progress": 45}],
        "futureField": {"retained": [1, 2, 3]},
    })


async def read_raw(page):
    return await page.evaluate("key => localStorage.getItem(key)", KEY)


@asynccontextmanager
async def fixture(browser, raw, *, slow_cdn=False):
    # Seed once per context, so a reload or second tab cannot reset test data.
    url = urlsplit(URL)
    state = {"origins": [{
        "origin": f"{url.scheme}://{url.netloc}",
        "localStorage": [{"name": KEY, "value": raw}],
    }]}
    ctx = await browser.new_context(storage_state=state, timezone_id="UTC", reduced_motion="reduce")
    release = asyncio.Event()
    errors = []

    async def hold_cdn(route):
        if slow_cdn:
            await release.wait()
        await route.abort()

    async def open_tab():
        page = await ctx.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        # A broken synchronous CDN dependency would stall DOMContentLoaded.
        await page.goto(URL, wait_until="commit")
        await expect(page.locator("#heroLevel")).to_be_visible()
        await page.wait_for_function("typeof toggleTask === 'function' && typeof db === 'object'", timeout=5000)
        return page

    await ctx.clock.set_fixed_time(NOW)
    await ctx.route("https://cdn.jsdelivr.net/**", hold_cdn)
    try:
        yield open_tab
        assert not errors, errors
    finally:
        release.set()
        await ctx.close()


def check_legacy(data):
    assert sorted(t["id"] for t in data["tasks"]) == ["a", "b"]
    assert [g["progress"] for g in data["goals"]] == [45]
    assert data["futureField"] == {"retained": [1, 2, 3]}


async def legacy_and_duplicates(browser):
    async with fixture(browser, legacy_snapshot(), slow_cdn=True) as open_tab:
        page = await open_tab()
        check_legacy(await page.evaluate("db"))
        await page.evaluate("toggleTask('a')")
        await page.evaluate("toggleTask('b')")
        data = json.loads(await read_raw(page))
        check_legacy(data)
        assert all(t["done"] for t in data["tasks"])
        assert data["activityXP"] == 100
        # Ensure the daily readout also excludes the suppressed reward.
        await expect(page.locator("#dayXP")).to_have_text(re.compile(r"\D*10\D*"))
        await page.reload(wait_until="commit")
        await expect(page.locator("#dayXP")).to_have_text(re.compile(r"\D*10\D*"))
        check_legacy(await page.evaluate("db"))
        assert await page.evaluate("db.activityXP") == 100


async def quota_and_retry(browser):
    async with fixture(browser, legacy_snapshot()) as open_tab:
        page = await open_tab()
        before = await read_raw(page)
        await page.evaluate("""() => {
          const original = Storage.prototype.setItem;
          window.restoreStorage = () => { Storage.prototype.setItem = original };
          Storage.prototype.setItem = function(key, value) {
            if (key === 'level-life-v1') throw new DOMException('Full', 'QuotaExceededError');
            return original.call(this, key, value);
          };
        }""")
        await page.evaluate("toggleTask('a')")
        assert await read_raw(page) == before
        assert await page.evaluate("db.activityXP === 90 && !db.tasks[0].done && !db.tasks[0].rewarded")
        await page.evaluate("restoreStorage()")
        await page.evaluate("toggleTask('a')")
        saved = json.loads(await read_raw(page))
        assert saved["activityXP"] == 100 and saved["tasks"][0]["rewarded"]


async def unreadable_backup(browser):
    broken = '{"tasks":[{"title":"Запись осталась в повреждённой копии"'
    async with fixture(browser, broken) as open_tab:
        page = await open_tab()
        assert await read_raw(page) == broken
        await page.evaluate("save()")
        assert await read_raw(page) == broken


async def simultaneous_tabs(browser):
    async with fixture(browser, legacy_snapshot("Сделать зарядку")) as open_tab:
        first, second = await open_tab(), await open_tab()
        await asyncio.gather(first.evaluate("toggleTask('a')"), second.evaluate("toggleTask('b')"))
        # Storage events are delivered to the other document asynchronously.
        for page in [first, second]:
            await page.wait_for_function("db.activityXP === 110", timeout=5000)
        saved = json.loads(await read_raw(first))
        check_legacy(saved)
        assert all(t["done"] and t["rewarded"] for t in saved["tasks"])
        assert saved["activityXP"] == 110


async def same_daily_in_two_tabs(browser):
    async with fixture(browser, '{"tasks":[],"goals":[]}') as open_tab:
        first = await open_tab()
        await first.locator("#adventure .origin.power").click()
        await first.locator("#goalForm button[type=submit]").click()
        await expect(first.locator(".focus-quest")).to_be_visible()
        second = await open_tab()
        quest = await first.evaluate("db.tasks[0].id")
        assert quest == await second.evaluate("db.tasks[0].id")
        await asyncio.gather(*(tab.evaluate("id=>toggleTask(id)", quest) for tab in [first, second]))
        saved = json.loads(await read_raw(first))
        assert saved["activityXP"] == 10 and saved["goals"][0]["progress"] == 7
        assert len(saved["tasks"]) == 1 and len(saved["goals"][0]["progressHistory"]) == 1
        for tab in [first, second]:
            await expect(tab.locator("#dayXP")).to_have_text("10")
            await expect(tab.locator(".focus-quest button")).to_have_count(0)


async def guard_cloud_writes(browser):
    async with fixture(browser, legacy_snapshot()) as open_tab:
        page = await open_tab()
        await page.evaluate("""async () => {
          syncUser={id:'a'};
          const first=localStorage.getItem(KEY);
          for(const bad of [{health:{meals:[null]}},{health:{weightLogs:[false]}},{tasks:[{date:45}]}]){
            try{downloadCloudSnapshot({payload:{tasks:[],goals:[],...bad}})}catch{}
            if(localStorage.getItem(KEY)!==first)throw Error('Malformed cloud data replaced a good local save');
          }
          let inserts=0, remote=null;
          supabaseClient={from:()=>({
            select(){return this},eq(){return this},
            insert(){inserts++;return this},async maybeSingle(){return {data:remote}}
          })};
          writeSyncMeta({userId:'a',dirty:false,remoteUpdatedAt:'2026-11-18T12:00:00Z'});
          await initSyncForUser({id:'b'});
          if(inserts||!document.querySelector('#syncStatus').textContent.includes('другим аккаунтом'))
            throw Error('Cross-account upload was not stopped');
          syncUser={id:'a'};
          const write=Storage.prototype.setItem;
          Storage.prototype.setItem=function(key,value){
            if(key===SYNC_META_KEY)throw new DOMException('Full','QuotaExceededError');
            write.call(this,key,value);
          };
          try{await toggleTask('a')}finally{Storage.prototype.setItem=write}
          const changed=localStorage.getItem(KEY);
          if(!JSON.parse(changed).tasks[0].done)throw Error('Missing local write');
          remote={payload:{tasks:[],goals:[]},updated_at:'2026-11-18T12:01:00Z'};
          await syncNow();
          if(!syncConflictData||changed!==localStorage.getItem(KEY))
            throw Error('Metadata failure allowed a cloud overwrite');
        }""")


async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=CHROMIUM, args=["--no-sandbox"])
        for case in [legacy_and_duplicates, quota_and_retry, unreadable_backup, simultaneous_tabs, same_daily_in_two_tabs, guard_cloud_writes]:
            await case(browser)
            print(f"{case.__name__} passed")
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
