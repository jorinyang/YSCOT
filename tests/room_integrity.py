"""Regression checks for roster and grading integrity, using a disposable local instance."""
import argparse
import csv
import io
import zipfile
from urllib.parse import urlencode

from ui_smoke import fixture, new_page, post, errors, expect, sync_playwright


def check_integrity(browser):
    with fixture(True) as base:
        ctx = browser.new_context(base_url=base, locale='zh-CN')
        api = ctx.request
        assert api.post('/auth/local', data={'password': 'demo'}).ok

        def admin(room='K7P2'):
            return api.get('/api/admin/state?room=' + room).json()

        def current_work():
            return api.get('/api/admin/state?room=K7P2&view=grading').json()['submissions']

        def rev(key):
            return next(s['revision'] for s in current_work() if s['key']==key)

        def enrolled(key, action, **fields):
            if action in ('delete','clear'):
                params=dict(view='cleanup', scope='student' if key else 'roster', key=key)
                fields['impactRevision']=api.get('/api/admin/state?room=K7P2',params=params).json()['revision']
            return api.post('/api/admin/student?room=K7P2', data=dict(action=action, key=key, **fields))

        def upload(key, batch, body):
            name, tail = key.split('|')
            params = dict(room='K7P2', name=name, tail=tail, task='T2', filename='work.md', batch=batch)
            assert api.post('/api/upload?' + urlencode(params), data=body).ok

        def file(key):
            return api.get('/api/file?' + urlencode(dict(room='K7P2', key=key, task='T2', i=0)))

        old, new = '学员 01|1000', '示例,更名|6012'
        upload(old, 'original', b'first document')
        assert file(old).body() == b'first document'
        post(ctx, 'score', {'key':old+'||T2', 'revision':rev(old+'||T2'), 'score': {'auto': 11, 'total': 11}})
        current=api.get('/api/admin/state?room=K7P2&view=grading').json()['submissions']
        previous=next(s for s in current if s['key']=='学员 02|1001||T1')
        post(ctx, 'score', {'key':previous['key'],'revision':previous['revision'],'reason':'重新核对','score': {'total': 0}})
        p = new_page(ctx)
        p.goto('/grader?room=K7P2')
        expect(p.locator('#svc')).to_have_text('已连接')
        rows = p.locator('#subs tbody tr')
        expect(rows.filter(has_text='学员 01').filter(has_text='T2')).to_contain_text('11 / 20')
        expect(rows.filter(has_text='学员 02')).to_contain_text('0 / 20')
        expect(rows.filter(has_text='学员 28')).to_contain_text('待评')
        with p.expect_download() as exp:
            p.click('#exportBtn')
        with exp.value.path().open(encoding='utf-8-sig', newline='') as f:
            grade_rows = {r[0]:r for r in csv.reader(f)}
        assert grade_rows['学员 01'][4] == '11'
        assert grade_rows['学员 02'][3] == '0'
        assert '待评' in grade_rows['学员 28'] and grade_rows['学员 28'][-1] == ''
        print('PASS  Saved points, zero, and pending grades stay distinct in UI and export')

        mobile=browser.new_context(base_url=base, viewport={'width':390,'height':844},locale='zh-CN')
        learner=new_page(mobile)
        learner.goto('/join?room=K7P2')
        learner.fill('#name','学员 01')
        learner.fill('#tail','1000')
        learner.click('#enter')
        expect(learner.locator('#mName')).to_have_text('学员 01')
        post(ctx, 'buzz', {'action': 'start'})
        assert api.post('/api/buzz?room=K7P2', data={'name': '学员 01', 'tail': '1000'}).ok
        assert enrolled(old, 'update', name='示例,更名', tail='6012').ok
        expect(learner.locator('#offline')).to_contain_text('签到信息已变更',timeout=7000)
        for action in ['draw','vote','buzz']:
            stale=mobile.request.post('/api/'+action+'?room=K7P2',data={'name':'学员 01','tail':'1000','choice':0})
            assert stale.status==409
        learner.get_by_text('返回签到',exact=True).click()
        expect(learner.locator('#name')).to_be_visible()
        expect(learner.locator('#name')).to_have_value('')
        mobile.close()
        d = admin()
        assert len(d['students'])==60
        print('PASS  A stale phone stops polling after roster changes and cannot silently re-enroll')
        assert file(new).body() == b'first document'
        assert file(old).status == 404
        assert d['poll']['votes'][new] == 0 and old not in d['poll']['votes']
        assert d['buzz']['winnerKey'] == new
        assert post(ctx, 'quiz/student', {'key': new})['score'] == 100
        assert any(r['name'] == '示例,更名' and r['quizScore'] == 100 for r in d['students'])
        zipped = api.get('/api/admin/homework/zip?room=K7P2&task=T2')
        assert zipped.ok and zipped.headers.get('x-yscot-skipped') == '0'
        with zipfile.ZipFile(io.BytesIO(zipped.body())) as z:
            assert any(z.read(n) == b'first document' for n in z.namelist())
        roster = csv.reader(io.StringIO(api.get('/api/report.csv?room=K7P2').body().decode('utf-8-sig')))
        head=next(roster)
        assert head[:6]==['姓名','尾号','小组','投票','抢答','作业数']
        records={row[0]:row for row in roster}
        assert len(records['示例,更名'])==len(head) and records['示例,更名'][12]=='当前任务' and records['示例,更名'][10]=='100'
        assert records['学员 02'][8]=='0' and records['学员 28'][8]==''
        p.reload()
        expect(p.locator('#svc')).to_have_text('已连接')
        p.click('#downloadAll')
        p.select_option('[data-zip]','T2')
        with p.expect_download() as download:
            p.click('[data-start]')
        with zipfile.ZipFile(download.value.path()) as z:
            assert z.testzip() is None and any(z.read(n)==b'first document' for n in z.namelist())
            assert all('/T2/' in n for n in z.namelist()[1:])
        assert enrolled(new, 'update', name='学员 02', tail='1001').status == 409
        assert admin()['students'] == d['students']
        print('PASS  Correction retains work, ZIP, CSV, vote, paper and buzzer. Duplicate identity rejected')

        upload(new, 'second', b'new submission')
        assert file(new).body() == b'new submission'
        history = api.get('/api/admin/history?room=K7P2').json()['submissions']
        prior = next(s for s in history if s['key'] == new + '||T2')
        assert api.get('/api/file?room=K7P2&i=0&record=' + prior['id']).body() == b'first document'
        original = admin('Q4T8')['students']
        assert enrolled(new, 'delete').status==409
        post(ctx, 'score', {'key':new+'||T2','revision':rev(new+'||T2'),'score':{'total':16}})
        assert enrolled(new, 'delete').ok
        assert all(a['key'] != new for a in api.get('/api/report?room=K7P2').json()['quiz']['answers'])
        assert enrolled('', 'clear').status==409
        for sub in current_work():
            if not sub.get('score'):post(ctx,'score',{'key':sub['key'],'revision':sub['revision'],'score':{'total':0}})
        assert enrolled('', 'clear').ok
        stale='/api/state?room=K7P2&'+urlencode({'name':'学员 02','tail':'1001'})
        assert api.get(stale).status==409
        assert not admin()['students']
        assert not api.get('/api/report?room=K7P2').json()['quiz']['answers']
        assert api.get('/api/admin/history?room=K7P2').json()['quizzes']
        assert admin('Q4T8')['students'] == original
        print('PASS  Resubmission history retains original bytes. Roster clear leaves no orphan scores')

        assert api.post('/api/rooms/update', data={'code': 'K7P2', 'date': '2020-01-01'}).ok
        post(ctx, 'poll', {'question': '课堂练习', 'options': ['A','B']})
        p.goto('/home')
        expect(p.locator('#featured')).to_contain_text('D8N4')
        expect(p.locator('#roomTbl')).to_contain_text('往期 · 未关闭')
        assert p.locator('[data-edit="ROOM0"],[data-clear="ROOM0"]').count() == 0
        reset = p.locator('a[href*="ROOM0#room-reset"]')
        p.goto(reset.get_attribute('href'))
        expect(p.locator('#room-reset')).to_have_attribute('open', '')
        assert len(admin('Q4T8')['students']) == 32
        ctx.close()
        print('PASS  Historical activity is labelled and the default classroom has one reset entry')


if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('--browser', choices=['chromium','webkit'], default='chromium')
    args.add_argument('--executable')
    opts = args.parse_args()
    with sync_playwright() as runtime:
        b = getattr(runtime, opts.browser).launch(executable_path=opts.executable)
        check_integrity(b)
        b.close()
        assert not errors, errors
