"""Check original files, bounded previews, and the actual payload sent to the local test model."""
import argparse
from ui_smoke import fixture, new_page, expect, sync_playwright, fits, post, errors
from model_fixture import model_fixture


def check_excerpts(browser):
    with fixture() as base, model_fixture() as model:
        teacher=browser.new_context(base_url=base,locale='zh-CN')
        assert teacher.request.post('/auth/local',data={'password':'demo'}).ok
        p=new_page(teacher)
        from urllib.parse import urlencode
        from zipfile import ZipFile,ZIP_DEFLATED
        from io import BytesIO
        from model_fixture import ASSIGNMENT
        archive=BytesIO()
        with ZipFile(archive,'w',ZIP_DEFLATED) as z:
            z.writestr('case.md','原始标记先删除\n第一次演练通过。')
            z.writestr('页面.html','<script>脚本内容</script><h1>方案说明</h1><p>同伴可复现</p>')
            z.writestr('image.png',b'No binary to model')
            z.writestr('deep.zip',b'No recursive expansion')
            z.writestr('too-long.txt','超大单项'*32000)
        post(teacher,'model',model.config)
        task=post(teacher,'tasks',{'tasks':[ASSIGNMENT]})['tasks'][0]['id']
        me={'name':'助评样本','tail':'0246'}
        key='助评样本|0246||'+task
        http=teacher.request
        assert http.post('/api/join?room=K7P2',data=me).ok
        q=urlencode({**me,'room':'K7P2','task':task,'filename':'附件原件.zip','staged':1,'batch':'batch01'})
        token=http.post('/api/upload?'+q,data=archive.getvalue()).json()['token']
        assert http.post('/api/homework?room=K7P2',data={**me,'task':task,'batch':'batch01','tokens':[token],'revision':''}).ok
        p.goto('/grader?room=K7P2')
        p.fill('#gradeQuery','助评样本')
        p.click('[data-person]:visible')
        expect(p.locator('[data-assist]')).to_be_disabled()
        p.click('[data-read]')
        expect(p.locator('[data-excerpt-msg]')).to_contain_text('跳过 3')
        preview=p.locator('[data-excerpt]').input_value()
        assert '第一次演练' in preview and '同伴可复现' in preview
        assert '脚本内容' not in preview and '超大单项' not in preview and not model.calls
        p.locator('[data-excerpt]').fill(preview.replace('原始标记先删除','核对后可发送'))
        p.click('[data-assist]')
        p.wait_for_selector('[data-adopt]')
        assert len(model.calls)==1 and '核对后可发送' in model.seen[-1]['content']
        assert all(v not in str(model.seen[-1]) for v in ('原始标记','0246','助评样本','附件原件','No binary'))
        fits(p)
        for w in (1440,390,320):
            p.set_viewport_size({'width':w,'height':760})
            p.locator('[data-adopt]').scroll_into_view_if_needed()
            fits(p)
            top=p.locator('#detailCard').bounding_box()['y']
            assert p.locator('#closeDetail').bounding_box()['y']>top
            assert p.locator('.grade-person').bounding_box()['y']>=top
        print('PASS  ZIP extracts only supported entries. Preview, redaction, selective disclosure and sticky controls')
        p.locator('[data-excerpt]').fill('其他内容')
        expect(p.locator('[data-adopt]')).to_be_hidden()
        p.click('#closeDetail')
        current=http.get('/api/admin/state?room=K7P2&view=grading').json()
        sub=next(s for s in current['submissions'] if s['key']==key)
        assert sub['score'] is None and not sub['text']
        assert http.get('/api/file?'+urlencode({'key':key.split('||')[0],'task':task,'i':0,'room':'K7P2'})).body()==archive.getvalue()
        assert http.post('/api/admin/homework/excerpt?room=K7P2',data={'key':key,'revision':'other','index':0}).status==409
        # The default view is intentionally limited to current tasks. Populate
        # new, verifiable text submissions rather than relying on retired work.
        from scenario import Room, sample
        r=Room(teacher,code='K7P2')
        for i in range(8):
            extra=sample('核对样本'+str(i),str(5100+i))
            r.join(extra)
            r.work(task,extra,'新的正文'+str(i))
        p.reload()
        expect(p.locator('#pendingCount')).to_have_text('9')
        p.click('#aiRescore')
        p.locator('dialog[open] [data-snippet]').first.evaluate("n=>n.parentElement.open=true")
        p.locator('dialog[open] [data-snippet]').first.fill('仅发送本摘录')
        p.click('dialog[open] [data-assist]')
        expect(p.locator('[data-check]')).to_be_visible()
        assert model.seen[1]['content']=='仅发送本摘录'
        assert len(model.seen)==9
        assert all('原始标记' not in str(x) for x in model.seen)
        teacher.close()
        print('PASS  Stale preview rejected, suggestion invalidated after edits, original file intact and batch excerpts honoured')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser', choices=['chromium','webkit'], default='chromium')
    parser.add_argument('--executable')
    cli = parser.parse_args()
    with sync_playwright() as playwright:
        browser = getattr(playwright, cli.browser).launch(executable_path=cli.executable)
        check_excerpts(browser)
        browser.close()
        assert not errors, errors
