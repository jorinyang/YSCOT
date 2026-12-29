"""Local manager assignment and presentation of simulated role-specific page data."""
import argparse
from ui_smoke import fixture, errors, expect, new_page, fits, sync_playwright


def check_team(browser):
    with fixture(True) as url:
        ctx=browser.new_context(base_url=url,locale='zh-CN')
        api=ctx.request
        assert api.post('/auth/local',data={'password':'demo'}).ok
        for name,role in [('初级助教','assistant'),('旁听老师','viewer'),('主讲老师','teacher')]:
            assert api.post('/api/teachers',data={'name':name,'role':role,'dept':'教学运营'}).ok
        a=new_page(ctx,True)
        b=new_page(ctx)
        for p in (a,b):
            p.goto('/room-setup?code=K7P2#team')
            expect(p.locator('#choices label')).to_have_count(2)
            expect(p.locator('#choices')).not_to_contain_text('主讲老师')
            fits(p)
        b.locator('#choices input').first.check()
        b.click('#teamSave')
        expect(b.locator('#teamMsg')).to_contain_text('已保存')
        a.locator('#choices input').last.check()
        a.click('#teamSave')
        expect(a.locator('#teamMsg')).to_contain_text('内容已更新')
        a.click('#teamReload')
        a.click('dialog [data-ok]')
        expect(a.locator('#choices input').first).to_be_checked()
        expect(a.locator('#choices input').last).not_to_be_checked()
        a.locator('#choices input').last.check()
        a.click('#teamSave')
        expect(a.locator('#memberCount')).to_have_text('2 人')
        assert len(api.get('/api/admin/team?room=K7P2').json()['members'])==2
        assert not api.get('/api/admin/team?room=D8N4').json()['members']
        print('PASS  Manager reads eligible members, assigns and reloads, catches conflict, other class unchanged')

        # Simulate presentation data; the policy functions themselves are tested separately in roles.test.mjs.
        def using_role(role):
            def decorate(route):
                result=route.fetch()
                data=result.json()
                if 'teacher' in data:
                    data['teacher']['role']=role
                elif 'rooms' in data:
                    data['rooms']=[dict(x,role=role) for x in data['rooms'] if x['code']=='K7P2']
                else:
                    data['role']=role
                route.fulfill(response=result,json=data)
            return decorate
        a.on('dialog',lambda dialog:dialog.dismiss())
        for pattern in ('**/api/rooms','**/api/me','**/api/report?*','**/api/admin/state?*'):
            a.route(pattern,using_role('assistant'))
            b.route(pattern,using_role('viewer'))
        for page in (a,b):
            page.goto('/home')
            expect(page.locator('#roomTbl')).to_contain_text('K7P2')
            expect(page.locator('#newRoom')).to_be_hidden()
            expect(page.locator('[data-edit]')).to_have_count(0)
            expect(page.locator('[data-del]')).to_have_count(0)
            fits(page)
        a.goto('/room?code=K7P2')
        expect(a.locator('#links')).to_be_visible()
        expect(a.locator('#setupLink')).to_be_hidden()
        expect(a.locator('#roomSettings')).to_be_hidden()
        a.goto('/grader?room=K7P2')
        expect(a.locator('#svc')).to_have_class('pill on')
        expect(a.locator('#exportBtn')).to_be_hidden()
        expect(a.locator('#room-reset')).to_be_hidden()
        b.goto('/room?code=K7P2')
        b.wait_for_url('**/report?room=K7P2')
        expect(b.locator('#title')).to_contain_text('K7P2')
        expect(b.locator('#csv')).to_be_hidden()
        expect(b.locator('#opsLink')).to_be_hidden()
        expect(b.locator('#screenLink')).to_be_visible()
        ctx.close()
        print('PASS  Role-specific navigation and controls with simulated assignment views')
        projector=browser.new_context(base_url=url,locale='zh-CN')
        screen=new_page(projector)
        screen.goto('/screen?room=K7P2')
        expect(screen.locator('[data-tab=poll]')).to_have_attribute('aria-pressed','true')
        screen.click('[data-tab=groups]')
        expect(screen.locator('[data-tab=groups]')).to_have_attribute('aria-pressed','true')
        assert projector.request.get('/api/screen?room=K7P2').json()['screenDataTab']=='poll'
        projector.close()
        print('PASS  Guest projection switches its own tab, retaining the common classroom display')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser', choices=['chromium','webkit'], default='chromium')
    parser.add_argument('--executable')
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser=getattr(playwright,args.browser).launch(executable_path=args.executable)
        check_team(browser)
        browser.close()
        assert not errors, errors
