"""Local-only shared briefs, scope, allocation, provenance and teacher confirmation."""
from scenario import Room,A,check,expect,invite,json
from model_fixture import model_fixture

material='检验活动目标的方法是核对报名、到场和回访记录。以下是仅本次使用的示例。'
citation='讲义第十二章 · 仅供备题'
blueprint=dict(name='单元测试',audience='运营新同事',citation=citation,focus='能制定可量化的目标',level='应用',
    topics=[{'label':'目标','weight':60},{'label':'方法','weight':40}],
    counts={'choice':3,'judge':2},scores={'choice':3.5,'judge':2})

def sharing(browser,teacher,base):
    a,b=Room(teacher),Room(teacher)
    helper=invite(browser,base,a,'assistant','模板助教')
    lib=a.get('admin/quizbrief')
    def save(brief,version=lib['revision'],status=400,**opts):
        return a.admin('quizbrief',dict(action='save',revision=version,brief=brief,**opts),status)
    for invalid in (dict(focus=''),dict(level='不存在'),dict(name=' '),dict(scores={'choice':3.5,'judge':0}),
                    dict(counts={'choice':21}),dict(topics=[dict(label='目标',weight=99)]),
                    dict(topics=[dict(label='A',weight=50),dict(label='A',weight=50)]),
                    dict(topics=[dict(label='A',weight=99),dict(label='B',weight=1)])):
        save({**blueprint,**invalid})
    saved=save({**blueprint,'source':material,'token':'不要保留'},status=200)
    assert saved['items'][0]['versionNo']==1
    assert 'source' not in saved['items'][0] and 'token' not in saved['items'][0]
    assert helper.get('admin/quizbrief')['items']==saved['items']
    assert not b.get('admin/quizbrief')['items']
    save(blueprint,status=409,id=saved['id'])
    helper.admin('quizbrief',dict(action='remove',revision=saved['revision'],id=saved['id']),403)
    updated=save({**blueprint,'name':'复用'},saved['revision'],200,id=saved['id'])
    assert updated['items'][0]['versionNo']==2
    assert not a.admin('quizbrief',dict(action='remove',revision=updated['revision'],id=saved['id']))['items']
    helper.c.close()

def preparation(browser,teacher,base):
    r=Room(teacher)
    with model_fixture() as model:
        r.admin('model',model.config)
        p=r.pg('/ops?room={room}#quiz/bank')
        p.click('#quizGen')
        modal=p.locator('dialog.brief-dialog')
        expect(modal.locator('[data-library]')).to_be_enabled()
        p.fill('[data-name]',blueprint['name'])
        p.fill('[data-focus]',blueprint['focus'])
        p.fill('[data-citation]',citation)
        p.fill('[data-source]',material)
        p.fill('[data-score=choice]','3.5')
        p.click('[data-add]')
        p.fill('[data-topic]','目标')
        p.click('[data-add]')
        p.locator('[data-topic]').nth(1).fill('方法')
        p.locator('[data-weight]').first.fill('60')
        expect(modal.locator('[data-generate]')).to_be_disabled()
        p.locator('[data-weight]').nth(1).fill('40')
        expect(modal.locator('[data-allocation]')).to_contain_text('目标 3 题')
        expect(modal.locator('#generateCount')).to_contain_text('14.5 分')
        p.click('[data-brief-save]')
        expect(modal.locator('[data-library]')).to_contain_text('第 1 版')
        assert material not in json.dumps(r.get('admin/quizbrief'),ensure_ascii=False)
        with p.expect_download() as exported:
            p.click('dialog.brief-dialog [data-export]')
        raw=exported.value.path().read_bytes()
        brief=json.loads(raw)['brief']
        assert 'source' not in brief and brief['citation']==citation and 'id' not in brief
        assert not model.seen
        model.mode='misquote'
        p.click('[data-generate]')
        expect(p.locator('#briefCoverage')).to_contain_text('未归入知识点')
        expect(p.locator('#briefCoverage')).to_contain_text('1 题缺少')
        assert not r.get('admin/quizbank')['bank']['choice']
        request=model.seen[-1]
        assert request['scores']['choice']==3.5 and request['targets']==[dict(label='目标',count=3),dict(label='方法',count=2)]
        assert request['source']==material and citation not in json.dumps(request,ensure_ascii=False)
        p.reload()
        expect(p.locator('#briefCoverage')).to_contain_text('未归入知识点')
        p.click('[data-draft-edit="0"]')
        expect(p.locator('[data-edit-quote]')).to_have_value('')
        p.fill('[data-edit-topic]','目标')
        p.fill('[data-edit-quote]',material[:7])
        p.click('[data-apply]')
        expect(p.locator('#briefCoverage [data-diff=true]')).to_have_count(0)
        expect(p.locator('#examWarning')).to_contain_text('独立试做 0/5 道')
        p.click('#quizCommit')
        expect(p.locator('dialog[open]')).to_contain_text('尚未试做')
        p.keyboard.press('Escape')
        assert not r.get('admin/quizbank')['bank']['choice']
        p.click('#quizCommit')
        p.click('[data-proceed]')
        expect(p.locator('#savedBankTitle')).to_contain_text('5 道')
        p.click('[data-proceed]')
        expect(p.locator('#savedBankTitle')).to_contain_text('5 道')
        p.click('[data-step=plan]')
        expect(p.locator('#qs-choice')).to_have_value('3.5')
        qs=r.get('admin/quizbank')['bank']['choice']
        assert all(q['citation']==citation and q['quote']==material[:7] for q in qs)
        r.join(A)
        r.publish(dict(mode='seq',counts=brief['counts'],scores=brief['scores']))
        for q in r.own()['quiz']['questions']:
            assert not set(q).intersection(('quote','topic','citation','answer','ref','explanation'))
        assert citation not in json.dumps(r.own(),ensure_ascii=False)
        p.close()

        next_room=Room(teacher)
        p=next_room.pg('/ops?room={room}#quiz/bank',mobile=True)
        p.click('#quizGen')
        p.set_input_files('dialog.brief-dialog [data-file]',dict(name='自测.json',mimeType='application/json',buffer=raw))
        expect(p.locator('[data-name]')).to_have_value(brief['name'])
        expect(p.locator('[data-source]')).to_have_value('')
        p.click('[data-brief-save]')
        expect(p.locator('[data-library]')).to_contain_text('第 1 版')
        p.reload()
        p.click('#quizGen')
        item=next_room.get('admin/quizbrief')['items'][0]
        p.select_option('[data-library]',item['id'])
        expect(p.locator('[data-focus]')).to_have_value(brief['focus'])
        expect(p.locator('[data-source]')).to_have_value('')
        for width in (390,320,768,1440):
            p.set_viewport_size(dict(width=width,height=820))
            assert p.locator('.brief-dialog .st-dialog-scroll').evaluate('el=>el.scrollWidth<=el.clientWidth+1'),width
        p.click('[data-plan-only]')
        p.click('[data-proceed]')
        expect(p.locator('#qs-choice')).to_have_value('3.5')
        assert len(model.seen)==1
        p.close()

if __name__=='__main__':
    check(sharing,preparation)
