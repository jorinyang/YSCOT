"""Exercise a mixed bank through the actual plan, mobile controller, MCP and late joins."""
from scenario import Room,A,B,C,check,expect,json
from model_fixture import model_fixture

def mixed_bank(browser,teacher,base):
    r=Room(teacher)
    r.bank({'judge':[{'q':'已有题不在选择范围','answer':'错'}]})
    added=r.bank({'judge':[{'q':f'需要考核第 {i} 点','topic':'操作规范','answer':'对','quote':'依据原文'} for i in range(4)]})
    token=teacher.request.get('/api/me/mcp-token').json()['token']
    def mcp(action,fail=False,**payload):
        packet={'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':action,'arguments':{'room':r.code,**payload}}}
        response=teacher.request.post('/mcp',headers={'Authorization':'Bearer '+token},data=packet).json()['result']
        assert bool(response.get('isError'))==fail
        if not fail:return json.loads(response['content'][0]['text'])
    def save(pool):
        return dict(action='savePlan',revision=added['revision'],counts={'judge':2},scores={'judge':5},mode='random',pool=pool)
    for invalid in ([],['missing'],added['accepted'][:1],added['accepted'][:1]*2,[*added['accepted'],'lost']):
        r.admin('quiz',save(invalid),400)
    p=r.pg('/ops?room={room}#quiz/plan',mobile=True)
    p.click('#choosePool')
    modal=p.locator('dialog[open]')
    expect(modal.locator('[data-choices] label')).to_have_count(5)
    modal.locator('[data-find]').fill('操作规范')
    expect(modal.locator('[data-choices] label')).to_have_count(4)
    modal.locator('[data-all]').click()
    modal.locator('[data-commit]').click()
    expect(p.locator('#poolInfo')).to_contain_text('限选 4 道')
    expect(p.locator('#qa-judge')).to_have_text('4')
    expect(p.locator('#qc-judge')).to_have_value('4')
    p.fill('#qc-judge','2')
    p.fill('#qs-judge','5')
    p.select_option('#quizMode','random')
    p.click('#previewPaper')
    expect(modal).not_to_contain_text('已有题')
    expect(modal.locator('.brief-quote').first).not_to_be_visible()
    modal.locator('[data-show-key]').click()
    expect(modal.locator('.brief-quote').first).to_be_visible()
    modal.locator('.st-dialog-foot [data-dismiss]').click()
    p.click('#saveRoomPlan')
    expect(p.locator('#quizPublish')).to_be_enabled()
    saved=mcp('quiz.plan')
    assert saved['plan']['config']['pool']==added['accepted']
    mcp('quiz.publish',fail=True,planRevision=saved['planRevision'],pool=[])
    r.join(A)
    m=r.pg('/remote?room={room}#action',mobile=True)
    m.click('[data-pad=action]')
    expect(m.locator('#planStamp')).to_contain_text('限 4 题')
    m.click('#quizStart')
    expect(m.locator('dialog[open]')).to_contain_text('限定的 4 题')
    m.click('dialog[open] [data-ok]')
    expect(m.locator('#quizStart')).to_be_disabled()
    r.join(B,C)
    for me in (A,B,C):
        q=r.own(me)['quiz']
        assert len(q['questions'])==2 and q['total']==10
        assert all(row['id'] in added['accepted'] and '已有题' not in row['q'] for row in q['questions'])
        r.submit(me)
    r.close()
    plan=mcp('quiz.plan')
    mcp('quiz.publish',planRevision=plan['planRevision'])
    assert all(x['id'] in added['accepted'] for x in r.own()['quiz']['questions'])
    r.close()
    r.admin('quizbank',dict(action='replace',revision=added['revision'],bank={'judge':[dict(q='全新题目',answer='对')]}))
    mcp('quiz.publish',fail=True)
    expect(p.locator('#planIssue')).to_contain_text('重新选题')
    p.click('#clearPool')
    expect(p.locator('#qa-judge')).to_have_text('1')
    p.close();m.close()

def generated_only(browser,teacher,base):
    r=Room(teacher)
    r.bank({'judge':[dict(q='与本次命题无关的旧题',answer='错')]})
    with model_fixture() as model:
        r.admin('model',model.config)
        p=r.pg('/ops?room={room}#quiz/bank')
        p.click('#quizGen')
        p.fill('[data-source]','课程目标和交付物')
        p.click('[data-generate]')
        p.click('#quizCommit')
        expect(p.locator('dialog[open]')).to_contain_text('尚未试做')
        assert len(r.get('admin/quizbank')['bank']['judge'])==1
        p.click('[data-proceed]')
        expect(p.locator('dialog[open]')).to_contain_text('只用本批候选题组卷')
        p.click('[data-proceed]')
        p.click('[data-step=plan]')
        expect(p.locator('#poolInfo')).to_contain_text('限选 5 道')
        expect(p.locator('#qa-judge')).to_have_text('2')
        p.select_option('#quizMode','seq')
        p.click('#saveRoomPlan')
        expect(p.locator('#quizPublish')).to_be_enabled()
        p.reload()
        expect(p.locator('#poolInfo')).to_contain_text('限选 5 道')
        r.join(A)
        r.admin('quiz',dict(action='startPreset',revision=r.state()['quiz']['plan']['revision']))
        q=r.own()['quiz']
        assert len(q['questions'])==5 and q['total']==10
        assert not any('旧题' in item['q'] for item in q['questions'])
        p.close()

if __name__=='__main__':
    check(mixed_bank,generated_only)
