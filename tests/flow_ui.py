"""Public guide navigation and classroom entry points on a disposable preview."""
import argparse
from ui_smoke import fixture, expect, errors, new_page, fits, MOBILE, sync_playwright


def check_flow(browser):
    with fixture(True) as base:
        c = browser.new_context(base_url=base, locale='zh-CN', reduced_motion='reduce')
        p = new_page(c)
        calls = []
        p.on('request', lambda r: calls.append(r.url) if '/api/' in r.url else None)
        p.goto('/flow?room=K7P2#homework/3')
        expect(p.locator('.node[aria-current]')).to_contain_text('提交作业')
        assert not [cookie for cookie in c.cookies() if cookie['name'] == 'gtsc_room']
        p.evaluate('window.YS.copy=async text=>{ window.copied=text;return true; }')
        p.click('#share')
        assert p.evaluate('window.copied') == base + '/flow#homework/3'
        p.keyboard.press('ArrowRight')
        expect(p.locator('#openStep')).to_have_attribute('href', '/grader?room=K7P2')
        p.keyboard.press('/')
        p.fill('#query', '题库 Excel')
        p.press('#query', 'Enter')
        expect(p.locator('#finder')).to_be_hidden()
        expect(p.locator('#openStep')).to_have_attribute('href', '/ops?room=K7P2#quiz/bank')
        p.click('#next')
        expect(p.locator('#detail')).to_contain_text('辅助出题')
        p.click('#prev')
        expect(p.locator('#detail')).to_contain_text('准备题库')
        assert not calls
        print('PASS  No classroom API request or room cookie, copy without room, search and keyboard navigation')

        expect(p.locator('#stories a')).to_have_count(9)
        destinations = set()
        for link in p.locator('#stories a').all():
            link.click()
            expect(link).to_have_attribute('aria-current', 'page')
            expect(p.locator('#routes path')).to_have_count(5)
            expect(p.locator('.node')).to_have_count(6)
            for i, step in enumerate(p.locator('.node').all(), 1):
                step.click()
                expect(step).to_have_attribute('aria-current', 'step')
                assert p.url.endswith('/'+str(i))
                assert p.locator('#detail h2').text_content() in step.text_content()
                url = p.locator('#openStep').get_attribute('href')
                assert url.startswith('/') and '~' not in url and ('?' not in url or 'K7P2' in url)
                destinations.add(url)
                fits(p)
            p.click('#next')
            expect(p.locator('#prev')).to_be_disabled()
        assert len(destinations) >= 19 and not calls
        print('PASS  All 54 steps with valid in-room links, controls and connectors')

        p.emulate_media(media='print')
        expect(p.locator('#printout article')).to_have_count(6)
        expect(p.locator('#printout')).to_be_visible()
        expect(p.locator('#steps')).to_be_hidden()
        p.emulate_media(media='screen')
        p.clock.install()
        p.click('#play')
        p.clock.fast_forward(9200)
        expect(p.locator('.node').nth(1)).to_have_attribute('aria-current', 'step')
        p.keyboard.press('Escape')
        expect(p.locator('#play')).to_have_attribute('aria-pressed', 'false')
        assert not calls
        p.goto('/flow#exam/6')
        expect(p.locator('#openStep')).to_have_attribute('href', '/home')
        current=p.locator('#stories a[aria-current]')
        for w in (390, 320, 360, 540, 760, 850, 1024, 1366):
            p.set_viewport_size({'width':w, 'height':760})
            fits(p)
            expect(current).to_be_in_viewport(ratio=.98,timeout=2500)
            assert p.locator('#next').bounding_box()['height'] <= 47
            assert p.locator('#counter').bounding_box()['height'] < 32
        p.set_viewport_size(MOBILE)
        p.goto('/flow#exam/2')
        expect(p.locator('#detail')).to_contain_text('辅助出题')
        expect(current).to_be_in_viewport(ratio=.98,timeout=2500)
        p.keyboard.press('/')
        p.fill('#query','异常处理')
        p.press('#query','Enter')
        expect(current).to_have_text('异常处理')
        expect(current).to_be_in_viewport(ratio=.98,timeout=2500)
        p.set_viewport_size({'width':1366,'height':760})
        print('PASS  Active workflow remains visible on direct mobile links, search and resize')
        print('PASS  Six-step print, timed playback, pause, no-room fallback, narrow and large screens')
        p.goto('/demo')
        expect(p.locator('a[href="/flow"]')).to_be_visible()
        expect(p.locator('a.film').first).to_have_attribute('href','/assets/assessment.mp4')
        expect(p.locator('a.film').last).to_have_attribute('href','/assets/demo.mp4')
        fits(p)
        r=c.request.get('/assets/assessment.mp4',headers={'Range':'bytes=0-39'})
        assert r.status==206 and len(r.body())==40 and r.body()[4:8]==b'ftyp'
        assert r.headers['content-range'].startswith('bytes 0-39/')
        print('PASS  Public demonstration, chapter links and seekable ranged video')
        c.close()

        teacher = browser.new_context(base_url=base, locale='zh-CN')
        page = new_page(teacher, True)
        page.goto('/login?local=1')
        expect(page.locator('a[href="/flow"]')).to_be_visible()
        assert teacher.request.post('/auth/local', data={'password': 'demo'}).ok
        for path in ('/home','/room?code=K7P2'):
            page.goto(path)
            expect(page.locator('a[href^="/flow"]:visible')).to_have_count(1)
            if path=='/home':
                expect(page.locator('#modelFlow')).to_have_attribute('href','/flow#model/1')
            for w in (320, 360, 390, 860, 1200):
                page.set_viewport_size({'width':w,'height':MOBILE['height']})
                fits(page)
        for a in page.locator('#quick a').all():
            assert '?room=K7P2' in a.get_attribute('href')
        page.goto('/ops?room=K7P2#tasks')
        expect(page.locator('[data-hw-step="design"]')).to_have_attribute('aria-pressed','true')
        page.click('[data-tab="quiz"]')
        page.click('[data-step="plan"]')
        assert page.url.endswith('#quiz/plan')
        page.click('[data-tab="class"]')
        expect(page.locator('[data-zone="interact"]')).to_have_attribute('aria-pressed','true')
        page.click('[data-tab="quiz"]')
        assert page.url.endswith('#quiz/plan')
        ops=teacher.request.get('/api/admin/state?view=ops&room=K7P2').json()
        assert ops['submissions'] and all(list(row)==['task'] for row in ops['submissions'])
        assert page.goto('/hw-setup?room=K7P2').ok
        expect(page.locator('[data-hw-step="design"]')).to_have_attribute('aria-pressed','true')
        teacher.close()
        print('PASS  Login, workspace, room shortcuts, classroom and exam hash navigation')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser', choices=['chromium','webkit'], default='chromium')
    parser.add_argument('--executable')
    cli = parser.parse_args()
    with sync_playwright() as playwright:
        driver = getattr(playwright, cli.browser).launch(executable_path=cli.executable)
        check_flow(driver)
        driver.close()
        assert not errors, errors
