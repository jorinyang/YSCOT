"""Teacher settings, draft reuse and course generation. No real credentials or external model calls."""
import argparse
from ui_smoke import fixture, errors, expect, fits, new_page, post, sync_playwright
from model_fixture import model_fixture, QUESTIONS


def check_scope(browser):
    with fixture(True) as url, model_fixture() as model:
        c = browser.new_context(base_url=url, locale='zh-CN')
        http = c.request
        assert http.post('/auth/local',data={'password':'demo'}).ok
        p = new_page(c, True)
        p.goto('/home?room=D8N4#model')
        expect(p.locator('#mBase')).to_be_enabled()
        expect(p.locator('#mRoom')).to_have_value('D8N4')
        for field, key in (('mBase','baseUrl'),('mModel','model'),('mKey','apiKey')):
            p.fill('#'+field,model.config[key])
        p.select_option('#mRoom','K7P2')
        p.click('dialog [data-cancel]')
        expect(p.locator('#mRoom')).to_have_value('D8N4')
        p.click('#mTest')
        expect(p.locator('#mMsg')).to_contain_text('连接正常')
        expect(p.locator('#mMsg')).to_contain_text('尚未保存')
        # Another tab changes its current room. Saving must keep the explicit selection.
        def settings(room):
            response = http.get('/api/admin/state?view=settings&room='+room)
            assert response.ok and response.json()['room'] == room
            assert model.config['apiKey'] not in response.text()
            return response.json()['model']
        assert not settings('D8N4')['hasKey']
        original = settings('K7P2')
        p.click('#mSave')
        expect(p.locator('#mMsg')).to_contain_text('D8N4 · 已保存')
        assert settings('D8N4')['hasKey'] and original == settings('K7P2')
        expect(p.locator('#mKey')).to_have_value('')
        fits(p)
        p.fill('#mModel','stale-edit')
        post(c, 'model', model.config, 'D8N4')
        p.click('#mSave')
        expect(p.locator('#mMsg')).to_contain_text('内容已更新')
        assert settings('D8N4')['model'] == model.config['model']
        p.click('#mRetry')
        p.click('dialog [data-ok]')
        expect(p.locator('#mModel')).to_have_value(model.config['model'])
        p.select_option('#mRoom','K7P2')
        expect(p.locator('#mMsg')).to_contain_text('尚未配置')
        expect(p.locator('#mKey')).to_have_value('')
        second = new_page(c, True)
        second.goto('/ops?room=D8N4#model')
        expect(second.locator('#mdModel')).to_have_value(model.config['model'])
        expect(second.locator('[data-model-revision]')).to_contain_text('D8N4')
        model.expected_model = '课堂临时选择'
        second.fill('#mdModel',model.expected_model)
        second.click('#mdTest')
        status=second.locator('#mdStat')
        expect(status).to_contain_text('连接正常 · 课堂临时选择')
        expect(status).to_contain_text('尚未保存')
        model.mode = 'unavailable'
        second.click('#mdTest')
        expect(status).to_have_attribute('data-kind','warn')
        expect(status).to_contain_text('尚未保存')
        assert model.calls==['studio-test',model.expected_model,model.expected_model]
        model.mode='good'
        model.expected_model=model.config['model']
        assert settings('D8N4')['model']==model.config['model']
        post(c, 'model', model.config, 'D8N4')
        second.evaluate('refresh()')
        expect(second.locator('#mdStat')).to_contain_text('内容已更新')
        second.click('#mdSave')
        expect(second.locator('#mdModel')).to_have_value('课堂临时选择')
        assert settings('D8N4')['model']==model.config['model']
        second.click('#mdRetry')
        second.click('dialog [data-cancel]')
        expect(second.locator('#mdModel')).to_have_value('课堂临时选择')
        second.click('#mdRetry')
        second.click('dialog [data-ok]')
        expect(second.locator('#mdModel')).to_have_value(model.config['model'])
        second.click('#mdSave')
        expect(second.locator('#mdStat')).to_contain_text('D8N4 · 已保存')
        expect(second.locator('#mdKey')).to_have_value('')
        fits(second)
        second.close()
        print('PASS  Classroom editor preserves conflicting edits until explicit reload')
        print('PASS  Explicit room, cancelled switch, unsaved test, independent second tab, version conflict and reload')

        p.goto('/packages?room=D8N4')
        p.click('#newPackage')
        p.click('[data-kind=seriesForm]')
        expect(p.locator('#pkgModel')).to_contain_text('D8N4 · 已配置 studio-test')
        fits(p)
        p.fill('#genTitle','模型课程')
        p.fill('#genOutline','大纲'*4100)
        p.click('#genBtn')
        expect(p.locator('#genMsg')).to_contain_text('8000')
        assert len(model.calls) == 3
        p.fill('#genOutline','请演练复盘')
        assert settings('K7P2') == original
        p.click('#genBtn')
        expect(p.locator('dialog[open]')).to_contain_text('大纲已通过格式检查')
        assert not any(x['title']=='模型课程' for x in http.get('/api/packages').json()['packages'])
        p.click('[data-accept-outline]')
        expect(p.locator('#genMsg')).to_contain_text('生成完成')
        expect(p.locator('#genResult')).to_contain_text('素材 4 份 · 作业 6 项')
        assert len(model.calls) == 7
        pkg = p.locator('#tbl .file-row').filter(has_text='模型课程').locator('code').text_content()
        def record():
            return http.get('/api/package?pkg='+pkg).json()
        bundle = record()
        assert len(bundle['quiz']['choice']) == 6
        assert bundle['quiz']['short'][0]['explanation']
        assert len(bundle['homework']) == 6
        assert [c['pts'] for c in bundle['homework'][0]['rubric']]==[6,8,6]
        assert all(c['desc'] for c in bundle['homework'][0]['rubric'])
        assert bundle['course']['sections'][1]['title'] == '热身'
        assert bundle['promo']['headline'] == '课程示例'
        model.mode = 'unavailable'
        p.fill('#genTitle','不允许空包')
        p.click('#genBtn')
        expect(p.locator('#genMsg')).to_contain_text('课程包未生成')
        assert len(model.calls) == 11
        assert not any(x['title']=='不允许空包' for x in http.get('/api/packages').json()['packages'])
        model.mode = 'wrong count'
        p.fill('#genTitle','保留可用部分')
        p.click('#genBtn')
        expect(p.locator('dialog[open]')).to_contain_text('部分内容需核对')
        p.click('[data-accept-outline]')
        expect(p.locator('#genMsg')).to_contain_text('部分内容未生成。题库')
        expect(p.locator('#genResult')).to_contain_text('选择 0 题')
        assert len(model.calls) == 15
        model.mode = 'good'
        print('PASS  Four scoped requests per course, never truncates long input, no empty shell, partial result explicitly marked')

        def save(data, revision=None):
            return http.post('/api/package/save',data={'pkg':pkg,'type':'quiz','data':data,'revision':revision})
        for bad in ({'choice':[dict(QUESTIONS['choice'],answer='')]},
                    {'judge':[dict(QUESTIONS['judge'],answer='未知')]},
                    {'blank':[{'q':'缺少答案'}]},
                    {'short':[{'q':'缺少参考'}]}):
            assert save(bad).status == 400
        assert record()['quiz'] == bundle['quiz']
        p.goto('/package-edit?pkg='+pkg+'&type=quiz&room=D8N4')
        expect(p.locator('#applyQuiz')).to_be_enabled()
        p.click('#applyQuiz')
        expect(p.locator('dialog')).to_contain_text('将覆盖')
        old = http.get('/api/admin/quizbank?room=D8N4').json()
        revised = {'judge':[QUESTIONS['judge']]}
        assert save(revised, bundle['revisions']['quiz']).ok
        assert save(bundle['quiz'], bundle['revisions']['quiz']).status == 409
        p.click('dialog [data-ok]')
        expect(p.locator('dialog')).to_contain_text('内容已更新')
        assert old == http.get('/api/admin/quizbank?room=D8N4').json()
        p.click('dialog [data-cancel]')
        p.reload()
        p.click('#applyQuiz')
        expect(p.locator('dialog')).to_contain_text('将覆盖')
        saved = post(c,'quizbank',{'action':'replace','bank':{'blank':[QUESTIONS['blank']]}},'D8N4')
        p.click('dialog [data-ok]')
        expect(p.locator('dialog')).to_contain_text('内容已更新')
        assert saved['revision']==http.get('/api/admin/quizbank?room=D8N4').json()['revision']
        p.click('dialog [data-cancel]')
        p.click('[data-type=homework]')
        p.click('#applyHw')
        expect(p.locator('dialog')).to_contain_text('将替换')
        p.click('[data-plan=replace]')
        p.click('dialog [data-ok]')
        expect(p.locator('#applyMsg')).to_contain_text('已应用 6 道作业题')
        assert len(http.get('/api/admin/tasks?room=D8N4').json()['tasks'])==6
        c.close()
        print('PASS  No invented answers, lost-update protection for source and target, explicit confirmation and application')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser', choices=['chromium','webkit'], default='chromium')
    parser.add_argument('--executable')
    cli = parser.parse_args()
    with sync_playwright() as playwright:
        browser = getattr(playwright, cli.browser).launch(executable_path=cli.executable)
        check_scope(browser)
        browser.close()
        assert not errors, errors
