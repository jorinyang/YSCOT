"""Isolated UI regression checks. Requires Python 3.10+, Playwright, a browser and Node.js."""
import argparse
import os
import socket
import subprocess
import tempfile
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ROOM = 'K7P2'
MOBILE = {'width': 390, 'height': 844}
DESKTOP = {'width': 1440, 'height': 900}
errors = []


@contextmanager
def fixture(showcase=False):
    """Never accept an external URL. Each run owns a fresh local server and data."""
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    url = f'http://127.0.0.1:{port}'
    with tempfile.TemporaryDirectory(prefix='yscot-test-') as scratch:
        server = subprocess.Popen(
            ['node', 'tests/preview.mjs', str(port)] + (['--showcase'] if showcase else []), cwd=ROOT,
            env={**os.environ, 'TEMP': scratch, 'TMP': scratch, 'TMPDIR': scratch}
        )
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError('Failed to start test server')
                try:
                    with urllib.request.urlopen(url + '/login', timeout=1) as res:
                        if res.status == 200:
                            break
                except OSError:
                    time.sleep(.1)
            else:
                raise RuntimeError('Test server timed out')
            yield url
        finally:
            server.terminate()
            server.wait(timeout=8)


def new_page(context, mobile=False):
    page = context.new_page()
    page.set_viewport_size(MOBILE if mobile else DESKTOP)
    page.on('pageerror', lambda err: errors.append(f'{page.url} {err}'))
    page.set_default_timeout(6500)
    return page


def fits(page):
    width = page.evaluate('document.documentElement.scrollWidth')
    assert width <= page.viewport_size['width'] + 1, (page.url, width, page.viewport_size)


def post(ctx, endpoint, data, room=ROOM):
    response = ctx.request.post('/api/admin/' + endpoint + '?room=' + room, data=data)
    result = response.json()
    assert response.ok and result.get('ok'), (endpoint, response.status, result.get('error'))
    return result


def check_student(browser, base, teacher):
    ctx = browser.new_context(base_url=base, locale='zh-CN', has_touch=True)
    page = new_page(ctx, True)
    page.goto('/join?room=K7P2')
    expect(page.locator('#roomTitle')).to_have_text('AI 办公实战课')
    page.fill('#name', '测试学员')
    page.fill('#tail', '12a4')
    expect(page.locator('#enter')).to_be_disabled()
    page.fill('#tail', '0123')
    page.route('**/api/join*', lambda route: route.abort(), times=1)
    page.click('#enter')
    expect(page.locator('#joinError')).to_contain_text('重试')
    expect(page.locator('#main')).to_be_hidden()
    page.press('#tail', 'Enter')
    expect(page.locator('#pollQuestion')).to_contain_text('AI')
    page.tap('[data-opt="1"]')
    selected = page.locator('[data-opt="1"]')
    expect(selected).to_have_attribute('aria-pressed', 'true')
    selected.focus()
    page.evaluate('refresh()')
    expect(selected).to_be_focused()
    page.click('#voteBtn')
    expect(page.locator('#pollCard')).to_be_hidden()
    expect(page.locator('#hwToast')).to_contain_text('投票成功')
    assert ctx.request.get('/api/screen?room=K7P2').json()['poll']['count'] == 49
    page.click('#drawBtn')
    expect(page.locator('#groupGot')).to_be_visible()
    fits(page)
    print('PASS  Sign-in failure and retry, keyboard, vote, roster, grouping')

    # Exercise real HTTP uploads, including one failed request and a second attempt.
    for task in ['T1', 'T2']:
        page.set_input_files(f'[data-hw="{task}"]', {
            'name': task + '.md', 'mimeType': 'text/markdown', 'buffer': b'example'
        })
    page.route('**/api/upload?*task=T2*', lambda route: route.abort(), times=1)
    page.click('#hwConfirm')
    page.click('[data-ok]')
    expect(page.locator('#hwToast')).to_contain_text('未成功')
    expect(page.locator('#hwPendingN')).to_have_text('1')
    expect(page.locator('.stat.pending')).to_contain_text('T2.md')
    expect(page.locator('.stat.ok')).to_have_count(1)
    page.click('#hwConfirm')
    page.click('[data-ok]')
    expect(page.locator('#hwPendingN')).to_have_text('0')
    expect(page.locator('.stat.ok')).to_have_count(2)
    expect(page.locator('#hwConfirm')).to_be_disabled()
    print('PASS  Partial upload failure, retry only failed files, accurate submission state')

    post(teacher, 'workshop', {'open': True})
    status=teacher.request.get('/api/admin/state?room=K7P2').json()['quiz']
    plan=post(teacher, 'quiz', {'action':'savePlan','revision':status['revision'],**status['config']})['plan']
    post(teacher, 'quiz', {'action': 'startPreset','revision':plan['revision']})
    page.evaluate('refresh()')
    expect(page.locator('.q-item')).to_have_count(1)
    for link in page.locator('.ws-files a').all():
        assert ctx.request.get(link.get_attribute('href')).ok
    page.locator('.q-opt').first.click()
    page.reload()
    expect(page.locator('.q-opt input').first).to_be_checked()
    expect(page.locator('#quizProgress')).to_contain_text('1 / 1')
    page.click('#quizSubmit')
    page.click('[data-ok]')
    expect(page.locator('#quizMsg')).to_contain_text('已提交')
    post(teacher, 'quiz', {'action': 'close'})
    post(teacher, 'workshop', {'open': False})
    page.evaluate('refresh()')
    expect(page.locator('#quizMeta')).to_have_text('考试已结束')
    page.goto('/join?room=D8N4')
    expect(page.locator('#gate')).to_be_visible()
    page.goto('/join?room=K7P2')
    expect(page.locator('#mName')).to_have_text('测试学员')
    page.click('#switchMe')
    page.click('[data-ok]')
    expect(page.locator('#gate')).to_be_visible()
    ctx.close()
    print('PASS  Materials, draft persistence, quiz submit/close, identity isolation and switch')


def check_ops(teacher):
    page = new_page(teacher)
    sent = []
    page.on('request', lambda r: sent.append(r.url) if r.method == 'POST' else None)
    page.goto('/ops?room=K7P2')
    expect(page.locator('#svc')).to_have_text('已连接')
    expect(page.locator('#opsVotes')).to_have_text('49')
    page.click('[data-shortcut="students"]')
    page.fill('#rosterFilter', '1057')
    expect(page.locator('#studentsBox tr[data-student]:visible')).to_have_count(1)
    page.click('#studentsBox button[data-edit]:visible')
    field = page.locator('input[data-edit="name"]')
    field.fill('未保存的草稿')
    page.evaluate('refresh()')
    expect(field).to_be_focused()
    expect(field).to_have_value('未保存的草稿')
    page.click('#studentsBox [data-cancel]')
    page.click('[data-tab="hw"]')
    page.click('[data-hw-step="design"]')
    task = page.locator('[data-hw-title]').first
    task.fill('作业草稿')
    page.evaluate('refresh()')
    expect(task).to_be_focused()
    expect(task).to_have_value('作业草稿')
    page.click('[data-tab="class"]')
    page.click('[data-zone="groups"]')
    for _ in range(3):
        page.evaluate('refresh()')
    page.click('#addGroup')
    expect(page.locator('[data-gren="H"]')).to_have_count(1)
    assert sum('/api/admin/groupadd?' in url for url in sent) == 1
    page.click('[data-perf="1"][data-g="H"]')
    expect(page.locator('#perfBox .rowflex>div').last.locator('span')).to_have_text('1')
    page.click('[data-zone="students"]')
    assert 'H' in page.locator('select[data-group]:visible option').all_text_contents()
    print('PASS  Roster and assignment draft survival, dynamic groups and one action per click')

    page.click('[data-zone="interact"]')
    page.click('#openBuilder')
    page.fill('#vpQ', '测试投票')
    page.fill('#vpOpts', '选项甲')
    page.click('#vpAdd')
    expect(page.locator('#vpMsg')).to_contain_text('至少两个')
    page.fill('#vpOpts', '选项甲\n选项乙\n选项丙')
    page.click('#vpAdd')
    expect(page.locator('.preset')).to_have_count(3)
    page.click('[data-vp-edit="2"]')
    page.fill('[data-name="question"]', '试投票')
    page.click('[data-ok]')
    expect(page.locator('.preset').last).to_contain_text('试投票')
    page.click('[data-start="2"]')
    page.click('[data-ok]')
    expect(page.locator('#pollResults h3')).to_have_text('试投票')
    expect(page.locator('#opsVotes')).to_have_text('0')
    page.click('#stopPoll')
    page.click('[data-ok]')
    expect(page.locator('#pollStat')).to_have_text('已结束')
    page.click('[data-vp-del="2"]')
    page.click('[data-ok]')
    expect(page.locator('.preset')).to_have_count(2)
    print('PASS  Poll validation, create/edit, replace, stop, delete and sync')

    for size in [DESKTOP, MOBILE, {'width': 320, 'height': 740}]:
        page.set_viewport_size(size)
        for tab in ['history', 'quiz', 'hw', 'class']:
            page.click(f'[data-tab="{tab}"]')
            expect(page.locator('#pane-' + tab)).to_be_visible()
            fits(page)
        for zone in ['interact', 'groups', 'students', 'workshop']:
            page.click(f'[data-zone="{zone}"]')
            expect(page.locator(f'[data-panel="{zone}"]')).to_be_visible()
            fits(page)
    page.set_viewport_size(DESKTOP)
    page.click('[data-tab="hw"]')
    for phase in ['design', 'intake', 'feedback', 'review']:
        page.click(f'[data-hw-step="{phase}"]')
        expect(page.locator(f'[data-hw-step="{phase}"]')).to_have_attribute('aria-pressed','true')
        fits(page)
    frame = page.frame_locator('#hwFrame')
    expect(frame.locator('#gradeRoom')).to_have_text('K7P2')
    expect(frame.locator('#svc')).to_have_text('已连接')
    print('PASS  Five main tabs, four classroom zones and four assignment steps, narrow layouts and embedded classroom ID')
    page.close()


def check_grading(teacher):
    page = new_page(teacher)
    sent = []
    page.on('request', lambda r: sent.append(r.url) if r.method == 'POST' else None)
    page.goto('/grader?room=K7P2')
    expect(page.locator('#svc')).to_have_text('已连接')
    page.fill('#gradeQuery', '0123')
    page.select_option('#gradeFilter', 'some')
    expect(page.locator('[data-person]:visible')).to_have_count(1)
    page.click('[data-person]:visible')
    expect(page.locator('#studentTitle')).to_contain_text('测试学员')
    file = page.locator('#detailBody a').first
    href = file.get_attribute('href')
    assert 'room=K7P2' in href and teacher.request.get(href).body() == b'example'
    # Hold the follow-up list refresh. A committed score must not lock the detail dialog.
    refreshing=[]
    page.route('**/api/admin/state?view=grading*',lambda route:refreshing.append(route),times=1)
    with page.expect_request('**/api/admin/score?*') as saving:
        page.locator('#detailBody input[type=number]').first.fill('13')
        page.locator('[data-ovr]').first.click()
    assert 'room=K7P2' in saving.value.url
    expect(page.locator('#detailBody')).to_contain_text('13 / 20')
    page.keyboard.press('Escape')
    expect(page.locator('#detailCard')).not_to_be_visible()
    assert refreshing
    refreshing[0].continue_()
    page.evaluate('refresh()')
    page.locator('#subs [data-open]').last.click()
    expect(page.locator('#studentTitle')).to_contain_text('测试学员')
    expect(page.locator('#detailBody')).to_contain_text('13 / 20')
    page.click('#closeDetail')
    page.click('.danger-zone summary')
    page.click('#resetAll')
    page.fill('[data-name="room"]', 'WRONG')
    page.click('[data-ok]')
    expect(page.locator('.gtsc-msg')).to_contain_text('不匹配')
    page.keyboard.press('Escape')
    assert not any('/api/admin/reset' in url for url in sent)
    fits(page)
    print('PASS  Open submissions from both lists, download real file, save score, cancel room reset')
    page.close()

def slide_sample():
    """The same three-page sample is used in the optional classroom showcase."""
    return (ROOT / 'tests' / 'fixtures' / 'classroom.pptx').read_bytes()


def check_content(teacher):
    page = new_page(teacher)
    page.goto('/room-setup?code=K7P2')
    expect(page.locator('#rpj')).to_be_enabled()
    expect(page.locator('#rpj')).to_have_value('AI 办公实战课')
    page.fill('#rpj', '课件联调')
    expect(page.locator('#toScreen')).not_to_be_checked()
    page.check('#toScreen')
    page.set_input_files('#pptxFile', {
        'name': '三页演示.pptx', 'mimeType': 'application/octet-stream', 'buffer': slide_sample()
    })
    expect(page.locator('#pptxList')).to_contain_text('三页演示')
    page.route('**/api/room/upload*', lambda r: r.abort(), times=1)
    page.set_input_files('#htmlFile', {
        'name': '第四讲.html', 'mimeType': 'text/html',
        'buffer': '<!doctype html><meta charset="utf-8"><h1>课堂示例网页</h1>'.encode()
    })
    expect(page.locator('#htmlRetry')).to_be_visible()
    page.click('#htmlRetry')
    expect(page.locator('#htmlList')).to_contain_text('第四讲')
    page.click('[data-preview]')
    expect(page.frame_locator('#previewFrame').locator('h1')).to_have_text('课堂示例网页')
    page.click('#closePreview')
    expect(page.locator('#rpj')).to_have_value('课件联调')
    page.click('#rsave')
    expect(page.locator('#rmsg')).to_contain_text('已保存')
    page.reload()
    expect(page.locator('#rpj')).to_have_value('课件联调')
    print('PASS  Setup, upload and retry, draft preservation, HTML preview, saved metadata')

    # Use separate pages so server state (not direct frame manipulation) drives the projector.
    remote = new_page(teacher, True)
    remote.goto('/remote?room=K7P2')
    expect(remote.locator('#connect')).to_have_text('已连接')
    remote.click('[data-view="course"]')
    expect(remote.locator('#pagePicker')).to_have_text('1 / 3')
    screen = new_page(teacher)
    screen.goto('/screen?room=K7P2')
    viewer = screen.frame_locator('#viewFrame')
    expect(viewer.locator('#pinfo')).to_have_text('1 / 3', timeout=12000)
    fits(remote)
    fits(screen)
    remote.click('#nextSlide')
    expect(viewer.locator('#pinfo')).to_have_text('2 / 3')
    remote.click('#pagePicker')
    remote.fill('[data-name="page"]', '4')
    remote.click('[data-ok]')
    expect(remote.locator('.gtsc-msg')).to_contain_text('超出')
    remote.fill('[data-name="page"]', '3')
    remote.click('[data-ok]')
    expect(viewer.locator('#pinfo')).to_have_text('3 / 3')
    expect(remote.locator('#nextSlide')).to_be_disabled()
    screen.keyboard.press('f')
    expect(viewer.locator('body.focus')).to_have_count(1)
    screen.keyboard.press('Escape')
    expect(viewer.locator('body.focus')).to_have_count(0)
    screen.keyboard.press('ArrowLeft')
    expect(viewer.locator('#pinfo')).to_have_text('2 / 3')
    expect(remote.locator('#pagePicker')).to_have_text('2 / 3', timeout=8500)
    remote.select_option('#courseFile', index=1)
    expect(viewer.frame_locator('#frame').locator('h1')).to_have_text('课堂示例网页', timeout=8500)
    remote.select_option('#courseFile', index=0)
    expect(viewer.locator('#pinfo')).to_have_text('1 / 3', timeout=8500)
    expect(viewer.locator('#slideNav')).to_be_visible()
    print('PASS  Remote PPTX paging, jump range, keyboard, HTML switch, return to page one')

    remote.click('#dataTabButtons [data-tab="poll"]')
    expect(screen.locator('#dataView')).to_be_visible()
    screen.close()
    remote.close()
    page.click('#htmlList [data-delfile]')
    page.click('[data-cancel]')
    expect(page.locator('#htmlList .file')).to_have_count(1)
    page.click('#htmlList [data-delfile]')
    page.click('[data-ok]')
    expect(page.locator('#htmlList .file')).to_have_count(0)
    page.close()
    print('PASS  Presentation removal cancellation and confirmed deletion in test fixture')

def check_packages(teacher):
    import re
    page = new_page(teacher, True)
    page.goto('/packages')
    expect(page.locator('#uploadForm')).to_be_visible()
    page.click('[data-kind="seriesForm"]')
    page.set_input_files('#genFile', {'name': 'outline.txt', 'mimeType': 'text/plain', 'buffer': '工作坊大纲'.encode()})
    expect(page.locator('#genCourseware')).to_have_value('工作坊大纲')
    page.click('[data-kind="uploadForm"]')
    page.fill('#title', '周五公开课')
    page.set_input_files('#file', {'name': 'sample.html', 'mimeType': 'text/html',
                                   'buffer': '<!doctype html><meta charset=utf-8><h1>原 HTML</h1>'.encode()})
    page.click('#upload')
    expect(page.locator('#tbl h3')).to_have_text('周五公开课')
    fits(page)
    page.fill('#pkgSearch', '查无此课')
    expect(page.locator('#tbl .file-row')).to_have_count(0)
    page.fill('#pkgSearch', '周五')
    pkg = page.locator('#tbl code').inner_text()
    page.click('#tbl a[href*="package-edit"]')
    expect(page.locator('#rawNotice')).to_be_visible()
    page.click('[data-add="sections"]')
    page.fill('.part [data-field=title]', '第一讲')
    page.click('[data-add="sections"]')
    page.fill('.part[open] [data-field=title]', '第二讲')
    page.fill('.part[open] [data-field=items]', '应用\n练习')
    page.click('[data-type=quiz]')
    page.click('#mode')
    page.fill('#editor', '{')
    page.click('#save')
    expect(page.locator('#msg')).to_contain_text('JSON')
    page.click('[data-type=course]')
    expect(page.locator('.part[open] [data-field=title]')).to_have_value('第一讲')
    page.click('#save')
    page.click('[data-cancel]')
    assert '原 HTML' in teacher.request.get(f'/pkg/{pkg}/index.html').text()
    page.click('#save')
    page.click('[data-ok]')
    expect(page.locator('#msg')).to_contain_text('已保存')
    page.click('[data-type=quiz]')
    expect(page.locator('#editor')).to_have_value('{')
    page.click('#reload')
    page.click('[data-ok]')
    expect(page.locator('#editor')).to_have_value(re.compile('choice'))
    page.click('#mode')
    page.click('[data-add=choice]')
    page.fill('[data-field=q]', '先明确什么？')
    page.fill('[data-field=options]', '目标\n封面色')
    page.fill('[data-field=answer]', 'C')
    page.click('#save')
    expect(page.locator('#msg')).to_contain_text('选项')
    page.fill('[data-field=answer]', 'A')
    page.click('#save')
    expect(page.locator('#msg')).to_contain_text('已保存')
    expect(page.locator('#applyQuiz')).to_be_disabled()
    page.select_option('#room', 'D8N4')
    page.click('#applyQuiz')
    expect(page.locator('dialog')).to_contain_text('D8N4')
    page.click('[data-cancel]')
    page.click('#applyQuiz')
    page.click('[data-ok]')
    expect(page.locator('#applyMsg')).to_contain_text('已应用 1 道试题')
    for tab, field, value in [('promo', 'headline', '公开课简介'), ('materials', 'title', '练习表格'), ('homework', 'title', '练习要求')]:
        page.click(f'[data-type={tab}]')
        if tab != 'promo':
            page.click(f'[data-add={tab}]')
        page.fill(f'[data-field={field}]', value)
        page.click('#save')
        expect(page.locator('#msg')).to_contain_text('已保存')
        if tab == 'promo':
            assert page.locator('#preview').get_attribute('href').endswith('/promo.html')
        fits(page)
    page.click('#applyHw')
    expect(page.locator('[data-ok]')).to_be_disabled()
    page.check('[data-approve]')
    page.click('[data-ok]')
    expect(page.locator('#applyMsg')).to_contain_text('已应用 1 道作业题')
    record = teacher.request.get('/api/package?pkg=' + pkg).json()
    assert record['course']['sections'][1]['items'] == ['应用', '练习']
    assert record['materials'][0]['title'] == '练习表格'
    assert record['quiz']['choice'][0]['answer'] == 'A'
    print('PASS  Text extraction, HTML replacement guard, five editor drafts, validation and room selection')
    page.goto('/shell?pkg=' + pkg + '&room=D8N4')
    deck = page.frame_locator('#frame')
    expect(deck.locator('h1')).to_have_text('第一讲')
    expect(page.get_by_role('link', name='遥控器')).to_have_attribute('href', re.compile(r'/remote\?room=D8N4$'))
    deck.locator('#next').click()
    expect(deck.locator('#pg')).to_have_text('2 / 2')
    fits(page)
    page.goto('/packages')
    page.click('#tbl [data-del]')
    page.click('[data-ok]')
    expect(page.locator('#tbl .file-row')).to_have_count(0)
    page.close()
    print('PASS  Playing a saved package in its selected room and deleting a test package')

def check_workspace(browser, base):
    import re
    ctx = browser.new_context(base_url=base, locale='zh-CN')
    page = new_page(ctx)
    page.goto('/login?local=1')
    page.fill('#pwd', 'demo')
    page.click('#local')
    page.wait_for_url('**/home')
    expect(page.locator('#featured')).to_contain_text('K7P2')
    page.click('[data-range="future"]')
    expect(page.locator('#roomTbl article')).to_have_count(2)
    page.click('[data-range="past"]')
    expect(page.locator('#roomTbl article')).to_have_count(2)
    page.click('#fReset')
    page.fill('#fDate', '2000-01-01')
    expect(page.locator('#roomTbl article')).to_have_count(0)
    page.click('#fReset')
    page.fill('#fKeyword', 'k7p2')
    expect(page.locator('#roomTbl article')).to_have_count(1)
    page.click('#newRoom')
    page.click('dialog [data-ok]')
    expect(page.locator('.gtsc-msg')).to_contain_text('请填写')
    page.fill('[data-name=project]', '课堂演练')
    page.select_option('[data-name=province]', label='广东省')
    page.select_option('[data-name=city]', label='深圳市')
    page.click('dialog [data-ok]')
    page.wait_for_url(re.compile(r'/room\?code=[A-Z0-9]+$'))
    code = page.url.split('=')[-1]
    expect(page.locator('#title')).to_contain_text('课堂演练')
    expect(page.locator('#qrcode canvas')).to_be_attached()
    page.click('#enlarge')
    expect(page.locator('#qrModal')).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.locator('#qrModal')).to_be_hidden()
    page.set_viewport_size(MOBILE)
    page.click('#mobileInvite')
    expect(page.locator('#inviteFoot')).to_contain_text(code)
    page.click('#qrClose')
    fits(page)
    page.goto('/home')
    page.fill('#fKeyword', code)
    expect(page.locator('#roomTbl article')).to_have_count(1)
    page.click('#roomTbl summary')
    page.click('[data-edit]')
    page.fill('[data-name=project]', '周末演练')
    page.click('dialog [data-ok]')
    expect(page.locator('#roomTbl')).to_contain_text('周末演练')
    page.click('#roomTbl summary')
    page.click('#roomTbl [data-del]')
    expect(page.locator('dialog')).to_contain_text(code)
    page.click('dialog [data-ok]')
    expect(page.locator('#roomTbl article')).to_have_count(0)
    fits(page)
    print('PASS  Local login, date and code search, room creation, QR enlargement, mobile edit and deletion')
    page.click('#tabTeachers')
    page.fill('#tName', '临时讲师')
    page.fill('#tDept', '示例部门')
    page.click('#tAdd')
    row = page.locator('#tTbl tr').filter(has_text='临时讲师')
    expect(row).to_have_count(1)
    fits(page)
    row.locator('[data-tedit]').click()
    page.fill('[data-name=name]', '轮值讲师')
    page.click('dialog [data-ok]')
    expect(page.locator('#tTbl')).to_contain_text('轮值讲师')
    page.goto('/teachers')
    row = page.locator('#tTbl tr').filter(has_text='轮值讲师')
    row.locator('[data-tdel]').click()
    page.click('dialog [data-ok]')
    expect(row).to_have_count(0)
    fits(page)
    ctx.close()
    print('PASS  Shared teacher directory creation, editing and removal in temporary data')


def check_display(teacher):
    page = new_page(teacher)
    page.goto('/screen?room=K7P2')
    expect(page.locator('.a-stage .n')).to_have_text('48')
    for mode in 'bca':
        page.click('#selectLook')
        page.click(f'[data-choice={mode}]')
        area = page.locator(f'.{mode}-stage')
        expect(area).to_be_visible()
        expect(area.locator('.num')).to_have_text(['20', '14', '9', '5'])
        if mode == 'c':
            expect(area.locator('.seats i')).to_have_count(60)
        fits(page)
    page.keyboard.press('ArrowLeft')
    expect(page.locator('.base-panel')).to_be_visible()
    expect(page.locator('#joinQR canvas')).to_be_attached()
    page.evaluate("""()=> {for(const t of ['homework','quiz','groups'])
                       document.querySelector('[data-tab='+t+']').click()}""")
    expect(page.locator('[data-tab=groups]')).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('#dataBody')).to_contain_text('星火')
    page.click('[data-tab=homework]')
    expect(page.locator('#dataBody')).to_contain_text('36')
    page.click('[data-tab=quiz]')
    expect(page.locator('.quiz-list .data-row')).to_have_count(16)
    page.keyboard.press('PageDown')
    expect(page.locator('.rank-switch')).to_contain_text('2 / 3')
    page.click('#switchRank')
    expect(page.locator('.quiz-list .data-row')).to_have_count(7)
    page.click('#switchRank')
    page.set_viewport_size(MOBILE)
    expect(page.locator('.quiz-list .data-row')).to_have_count(8)
    fits(page)
    page.emulate_media(reduced_motion='reduce')
    page.click('[data-tab=poll]')
    expect(page.locator('.a-stage')).to_be_visible()
    assert page.evaluate('YS.reduce.matches')
    fits(page)
    page.close()
    print('PASS  Three live vote layouts, all five projector tabs, rapid switches, paging and reduced motion')


def check_report(teacher):
    page = new_page(teacher)
    page.goto('/report?room=K7P2')
    expect(page.locator('#stu tbody tr')).to_have_count(61)
    page.fill('#search', '0123')
    row = page.locator('#stu tbody tr:visible')
    expect(row).to_have_count(1)
    expect(row.locator('td').nth(6)).to_contain_text('13')
    expect(row.locator('td').nth(7)).to_have_text('100')
    page.fill('#search', '')
    page.set_viewport_size(MOBILE)
    for tab in ['grp', 'quiz', 'stu']:
        page.click('[data-report=' + tab + ']')
        expect(page.locator('#' + tab + ' tbody tr').first).to_be_visible()
        fits(page)
    for selector in ['#csv', '#quizcsv']:
        url = page.locator(selector).get_attribute('href')
        assert url.endswith('?room=K7P2')
        response = teacher.request.get(url)
        assert response.ok and '测试学员' in response.body().decode('utf-8-sig')
    page.close()
    print('PASS  Report roster, separate homework and quiz scores, filters and both room-specific CSV exports')

def check_remote(teacher):
    url = '/api/admin/state?room=K7P2'
    full = teacher.request.get(url)
    slim = teacher.request.get(url + '&view=remote')
    admin, controller = full.json(), slim.json()
    assert controller['studentCount'] == len(admin['students'])
    assert controller['submissionCount'] == len(admin['submissions'])
    assert controller['poll']['count'] == len(admin['poll']['votes'])
    assert controller['groups'] == admin['groups']
    assert {'students', 'submissions', 'model'}.isdisjoint(controller)
    assert 'model' not in controller['config'] and 'votes' not in controller['poll']
    assert len(slim.body()) < len(full.body())
    print('PASS  Controller fields match admin counts. JSON bytes', len(full.body()), 'to', len(slim.body()))
    page = new_page(teacher, True)
    page.goto('/remote?room=K7P2#score')
    score = page.locator('.grow').first
    expect(score).to_be_visible()
    points = int(score.locator('.points').inner_text())
    score.locator('[data-d="1"]').click()
    expect(score.locator('.points')).to_have_text(str(points + 1))
    expect(page.locator('button[aria-busy=true]')).to_have_count(0)
    score.locator('[data-d="-1"]').click()
    expect(score.locator('.points')).to_have_text(str(points))
    fits(page)
    page.click('[data-pad=action]')
    page.click('#rollStart')
    expect(page.locator('#rollName')).not_to_have_text('')
    page.click('#rollStop')
    expect(page.locator('#rollStop')).to_be_disabled()
    page.click('#buzzToggle')
    expect(page.locator('#buzzStart')).to_be_enabled()
    page.click('#buzzStart')
    expect(page.locator('#buzzStat')).to_contain_text('抢答中')
    page.click('#buzzToggle')
    expect(page.locator('#buzzStat')).to_contain_text('未开启')
    fits(page)
    page.click('[data-pad=work]')
    page.fill('#wsMin', '6')
    page.click('#wsStart')
    expect(page.locator('#clock')).not_to_have_text('--:--')
    page.click('#cardPush')
    expect(page.locator('#wsStat')).to_have_text('已推送')
    page.click('#work [data-view=workshop]')
    expect(page.locator('button[aria-busy=true]')).to_have_count(0)
    screen = new_page(teacher)
    screen.goto('/screen?room=K7P2')
    expect(screen.locator('#workshopView')).to_be_visible()
    expect(screen.locator('#wsCard')).to_contain_text('拆解一项重复工作')
    expect(screen.locator('#wsClock')).not_to_have_text('--:--')
    page.click('#cardWithdraw')
    expect(page.locator('#wsStat')).to_have_text('未推送')
    page.click('#wsReset')
    page.click('[data-cancel]')
    expect(page.locator('#clock')).not_to_have_text('--:--')
    page.click('#wsReset')
    page.click('[data-ok]')
    expect(screen.locator('#wsClock')).to_have_text('--:--', timeout=8000)
    fits(page)
    page.click('[data-pad=display]')
    page.click('[data-tab=base]')
    expect(screen.locator('.base-panel')).to_be_visible(timeout=8500)
    screen.close()
    page.close()
    print('PASS  Mobile group scoring, roll call, buzzer, workshop card, timer reset and return to overview')

def check_auxiliary(teacher):
    page = new_page(teacher, True)
    token_requests = []
    page.on('request', lambda r: token_requests.append(r.method) if '/api/me/mcp-token' in r.url else None)
    page.goto('/home#model')
    expect(page.locator('#mBase')).to_be_enabled()
    expect(page.locator('#mMsg')).to_contain_text('尚未配置')
    fits(page)
    page.click('#pane-model summary')
    page.click('#mcpReset')
    expect(page.locator('dialog')).to_contain_text('旧令牌会立即失效')
    page.click('dialog [data-cancel]')
    page.click('[data-t=me]')
    expect(page.locator('#meInfo')).to_contain_text('本地讲师')
    fits(page)
    assert not token_requests
    print('PASS  Settings fields, cancelled reset and profile navigation without requesting a token')
    for widget, text in [('poll', 'AI'), ('groups', '星火'), ('quiz', '45 / 60'), ('buzz', '未开启')]:
        page.goto('/embed?room=K7P2&widget=' + widget)
        expect(page.locator('#body')).to_contain_text(text)
        fits(page)
    page.close()
    print('PASS  Embedded poll, group standings, quiz progress and buzzer modules')


def check_showcase(browser):
    with fixture(True) as base:
        ctx = browser.new_context(base_url=base, locale='zh-CN')
        assert ctx.request.post('/auth/local', data={'password': 'demo'}).ok
        page = new_page(ctx)
        page.goto('/course-screen?room=K7P2')
        expect(page.locator('#pinfo')).to_have_text('1 / 3', timeout=12000)
        page.keyboard.press('ArrowRight')
        expect(page.locator('#pinfo')).to_have_text('2 / 3')
        assert ctx.request.get('/api/screen?room=K7P2').json()['slide'] == 0
        page.goto('/packages')
        expect(page.locator('#tbl h3')).to_have_text('AI 办公实战课')
        page.goto('/join?room=K7P2')
        expect(page.locator('#roomTitle')).to_have_text('AI 办公实战课')
        # This is a fresh loopback-only fixture. Reset just its disposable secondary room.
        before = ctx.request.get('/api/screen?room=Q4T8').json()
        assert before['students'] == 32
        page.goto('/grader?room=Q4T8')
        page.click('.danger-zone summary')
        page.click('#resetAll')
        page.fill('[data-name="room"]', 'Q4T8')
        page.click('dialog [data-ok]')
        expect(page.locator('.gtsc-msg')).to_contain_text('作业待评')
        page.keyboard.press('Escape')
        work = ctx.request.get('/api/admin/state?room=Q4T8&view=grading').json()['submissions']
        for sub in work:
            if not sub.get('score'):
                post(ctx, 'score', {'key':sub['key'], 'revision':sub['revision'], 'score':{'total':0}, 'confirmBasis':True}, 'Q4T8')
        page.click('#resetAll')
        page.fill('[data-name="room"]', 'Q4T8')
        with page.expect_response('**/api/admin/reset?room=Q4T8') as reset:
            page.click('dialog [data-ok]')
        assert reset.value.ok
        expect(page.locator('dialog[open]')).to_have_count(0)
        assert ctx.request.get('/api/screen?room=Q4T8').json()['students'] == 0
        assert ctx.request.get('/api/screen?room=K7P2').json()['students'] == 60
        ctx.close()
    print('PASS  Confirmed reset affects only the selected disposable fixture room')
    print('PASS  Ready-to-use showcase and independent setup preview that leaves the live slide unchanged')

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser', choices=('chromium', 'webkit', 'firefox'), default='chromium')
    parser.add_argument('--executable', help='Path to a compatible local browser executable')
    args = parser.parse_args()
    with fixture() as base, sync_playwright() as runtime:
        browser = getattr(runtime, args.browser).launch(executable_path=args.executable)
        teacher = browser.new_context(base_url=base, locale='zh-CN')
        assert teacher.request.post('/auth/local', data={'password': 'demo'}).ok
        check_workspace(browser, base)
        check_auxiliary(teacher)
        check_display(teacher)
        check_student(browser, base, teacher)
        check_ops(teacher)
        check_grading(teacher)
        check_report(teacher)
        check_content(teacher)
        check_packages(teacher)
        check_remote(teacher)
        check_showcase(browser)
        browser.close()
        assert not errors, errors
        print('PASS  No uncaught page errors in', args.browser)


if __name__ == '__main__':
    main()
