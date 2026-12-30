"""A disposable preview teacher, local MCP client and mobile remote share a live class."""
import argparse
import json
from ui_smoke import fixture, errors, expect, fits, new_page, post, sync_playwright
from model_fixture import QUESTIONS


def check_channels(browser):
    with fixture() as url:
        c=browser.new_context(base_url=url,locale='zh-CN')
        http=c.request
        assert http.post('/auth/local',data={'password':'demo'}).ok
        # Mint a new local-only fixture credential using the normal settings workflow.
        auth={'Authorization':'Bearer '+http.get('/api/me/mcp-token').json()['token']}
        exercised=set()
        def call(tool,room='K7P2',fail=False,**data):
            packet={'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':tool,'arguments':{'room':room,**data}}}
            reply=http.post('/mcp',headers=auth,data=packet).json()['result']
            assert bool(reply.get('isError'))==fail,(tool,reply.get('content',[{}])[0].get('text','')[:90] if not fail else 'expected failure')
            if not fail:
                exercised.add(tool)
                return json.loads(reply['content'][0]['text'])
        def state(room='K7P2'):
            return http.get('/api/admin/state?room='+room).json()
        listed=http.post('/mcp',headers=auth,data={'jsonrpc':'2.0','id':2,'method':'tools/list'}).json()['result']['tools']
        assert len({t['name'] for t in listed})==len(listed)
        print('PASS ',len(listed),'distinct tools published by the disposable server')
        call('homework.list',room='missing',fail=True)
        effective=call('homework.list')
        student='/api/state?room=K7P2&name=Guide&tail=8778'
        assert http.post('/api/join?room=K7P2',data={'name':'Guide','tail':'8778'}).ok
        visible=http.get(student).json()['assignmentGuide']
        assert len(effective['tasks'])==state()['hwCount']==4 and effective['usingDefaults']
        assert [(t['id'],t['pts']) for t in visible]==[(t['id'],t['pts']) for t in effective['tasks']]
        task=call('homework.add',title='演练前',requirements=['列出目标'])['task']
        second=call('homework.add',title='演练后',requirements=['提交过程'])['task']
        assert task['id']!=second['id']
        edited=call('homework.update',id=task['id'],title='协作演练')['task']
        assert edited['title']=='协作演练'
        items=[{'t':'验收','pts':13,'desc':'结果可以验证'}]
        assert edited['id']!=task['id'] and edited['versionNo']==2
        call('rubric.put',task=task['id'],items=items,fail=True)
        revised=call('rubric.put',task=edited['id'],items=items)['task']
        assert revised!=edited['id']
        assert call('homework.list')['tasks'][0]['pts']==13
        assert state()['tasks'][0]['pts']==13==http.get(student).json()['tasks'][0]['pts']
        call('rubric.put',task='none',items=items,fail=True)
        call('homework.delete',id=second['id'])
        assert [t['id'] for t in state()['tasks']]==[revised]
        assert not state('D8N4')['tasks']
        print('PASS  MCP task IDs, current defaults and rubric match the workshop, other rooms stay independent')
        prev=state()['votePresets']
        call('votebank.put',mode='replace',presets=[{'question':'试题','options':['a']}],fail=True)
        assert prev==state()['votePresets']
        call('poll.start',question='甲',options=['A','B'])
        call('remote.control',action='poll.start',question='乙',options=['C','D'])
        assert state()['poll']['question']=='乙'
        history=http.get('/api/admin/history?room=K7P2').json()
        assert any(p['question']=='甲' for p in history['polls'])
        call('score.adjust',group='不存在的小组',delta=2,fail=True)
        print('PASS  Switching polls through remote.control archives the prior poll, invalid replacement keeps presets')
        post(c,'quizbank',{'action':'replace','bank':{'choice':[QUESTIONS['choice']]}},'D8N4')
        page=new_page(c,True)
        page.goto('/remote?room=D8N4#action')
        page.click('[data-pad=action]')
        expect(page.locator('#quizStart')).to_be_disabled()
        call('quiz.publish',room='D8N4',fail=True)
        raw=call('quiz.plan',room='D8N4')
        selection=call('quiz.plan',room='D8N4',action='save',revision=raw['revision'],planRevision='',mode='seq',
                       counts={'choice':1},scores={'choice':5})
        assert selection['plan']['points']==5
        expect(page.locator('#quizStart')).to_be_enabled()
        page.click('#quizStart')
        expect(page.locator('dialog')).to_contain_text('1 道')
        page.click('dialog [data-cancel]')
        assert not state('D8N4')['quiz']['paper']
        page.click('#quizStart')
        page.click('dialog [data-ok]')
        expect(page.locator('#quizStart')).to_be_disabled()
        expect(page.locator('#quizClose')).to_be_enabled()
        call('quiz.publish',room='D8N4',fail=True)
        page.click('#quizClose')
        expect(page.locator('dialog')).to_contain_text('无法继续提交')
        page.click('dialog [data-ok]')
        expect(page.locator('#quizStart')).to_be_enabled()
        call('quiz.publish',room='D8N4',mode='seq')
        call('remote.control',room='D8N4',action='quiz.close')
        assert not state('D8N4')['quiz']['paper']['active']
        assert state('D8N4')['quiz']['paper']['closedAt']
        fits(page)
        new=call('room.create',project='协作示例',city='深圳市',date='2026-09-01')['code']
        assert new in [x['code'] for x in call('room.list')]
        assert not call('homework.list',new)['tasks']
        call('remote.control',new,action='hw.open',fail=True)
        clean=call('report.export',new)
        assert clean['kind']=='summary' and clean['homework']['status']=='未布置'
        assert clean['homework']['total'] is None and 'people' not in clean
        first=call('homework.add',new,title='唯一一项')
        assert first['count']==1 and not call('homework.list',new)['usingDefaults']
        assert call('screen.url',new)['url']=='/screen?room='+new
        assert call('room.state',new)['room']==new and call('remote.state',new)['room']==new
        call('poll.stop')
        assert call('buzz.start',new)['ok']
        assert call('score.adjust',new,group='A',delta=2)['perf']==2
        assert call('report.export',new)['students']==0
        assert call('card.put',new,theme='现场任务',content='给出两个例子')['id']
        assert call('votebank.put',new,question='有帮助吗',options=['是','否'])['ok']
        assert call('material.put',new,**{'name':'材料','url':url+'/flow'})['ok']
        from urllib.parse import urlencode
        from io import BytesIO
        from zipfile import ZipFile
        identity={'name':'Guide','tail':'8778'}
        upload=urlencode({**identity,'room':'K7P2','task':revised,'filename':'proof.txt','staged':1,'batch':'proof'})
        token=http.post('/api/upload?'+upload,data=b'original text').json()['token']
        assert http.post('/api/homework?room=K7P2',data={**identity,'tokens':[token],'task':revised,'batch':'proof'}).ok
        summary=call('report.export')
        assert summary['scope']=='current' and summary['generatedAt'] and 'people' not in summary
        assert summary['homework']['submitted']==summary['homework']['pending']==1
        assert summary['homework']['status']=='待评' and summary['homework']['total'] is None
        key='Guide|8778||'+revised
        work=http.get('/api/admin/state?room=K7P2&view=grading').json()['submissions']
        rev=next(s['revision'] for s in work if s['key']==key)
        post(c,'score',{'key':key,'revision':rev,'score':{'total':0}})
        summary=call('report.export')
        assert summary['homework']['total']==0 and summary['homework']['status']=='已评完'
        full=call('report.export',scope='all',details=True)
        web=http.get('/api/report?room=K7P2&scope=all').json()['homework']
        assert full['scope']=='all' and full['kind']=='details' and len(full['people'])==full['students']
        assert full['homework']['count']==web['count']==sum(p['hwCount'] for p in full['people'])
        assert full['homework']['pending']==web['pending'] and full['homework']['graded']==web['scored']
        result=call('homework.download',student='Guide|8778')
        assert result['count']==1 and result['url'].startswith(url+'/')
        with ZipFile(BytesIO(http.get(result['url']).body())) as files:
            assert b'original text' in [files.read(path) for path in files.namelist()]
        assert exercised=={t['name'] for t in listed}
        print('PASS  Every published tool completed a normal local operation including the round trip of a synthetic attachment')
        c.close()
        print('PASS  Shared exam state, remote preview, cancel, confirm, active lock, closure, MCP publish and closure')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser', choices=['chromium','webkit'], default='chromium')
    parser.add_argument('--executable')
    cli = parser.parse_args()
    with sync_playwright() as playwright:
        browser = getattr(playwright,cli.browser).launch(executable_path=cli.executable)
        check_channels(browser)
        browser.close()
        assert not errors, errors
