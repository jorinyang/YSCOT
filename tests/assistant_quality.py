"""Check review boundaries in synthetic classrooms. Never contact a model service."""
from scenario import A, Room, check, expect, json
from model_fixture import model_fixture


def blind_attempt(browser, teacher, base):
    r = Room(teacher)
    with model_fixture() as model:
        r.admin('model', model.config)
        page = r.pg('/ops?room={room}#quiz/bank', mobile=True)
        data = dict(choice=[dict(q='哪个符合目标？', options=['目标','方法','数据','时间'],
                                 answer='A', quote='模拟讲义摘录', explanation='讲师核实的私有解析')],
                    judge=[dict(q='是否有不确定性', answer='错')])
        page.set_input_files('#quizFile', dict(name='测试.json',mimeType='application/json',
                                                buffer=json.dumps(data).encode()))
        expect(page.locator('#quizCommit')).to_be_enabled()
        page.click('#quizBlind')
        assert not model.seen
        page.locator('[data-solve="1"]').uncheck()
        page.click('[data-solve-now]')
        expect(page.locator('.blind-result')).to_have_count(1)
        expect(page.locator('.blind-result')).to_contain_text('答案有分歧')
        assert model.seen[-1]['questions']==[dict(no=1,type='choice',q=data['choice'][0]['q'],options=data['choice'][0]['options'])]
        assert not r.get('admin/quizbank')['bank']['choice']
        page.click('#quizCommit')
        expect(page.locator('dialog[open]')).to_contain_text('已核对 1 道')
        page.keyboard.press('Escape')
        page.click('#quizBlind')
        page.check('[data-with-quotes]')
        page.click('[data-solve-now]')
        expect(page.locator('.blind-result')).to_have_count(2)
        assert model.seen[-1]['questions'][0]['quote']=='模拟讲义摘录'
        assert 'material' not in model.seen[-1]
        page.click('#quizBlind')
        page.check('[data-compare-source]')
        page.fill('[data-audit-source]', '本轮对照材料')
        page.click('[data-solve-now]')
        expect(page.locator('.blind-result').first).to_contain_text('原材料 · 冲突')
        assert model.seen[-1]['material']=='本轮对照材料'
        assert all('quote' not in q and 'answer' not in q for q in model.seen[-1]['questions'])
        assert not page.evaluate('Object.values(localStorage).some(v=>v.includes("本轮对照材料"))')
        page.click('#quizBlind')
        page.check('[data-with-quotes]')
        page.click('[data-solve-now]')
        expect(page.locator('dialog[open]')).to_have_count(0)
        expect(page.locator('.blind-result').first).to_contain_text('答案有分歧')
        expect(page.locator('.blind-result').first).to_contain_text('原材料 · 冲突')
        assert 'material' not in model.seen[-1]
        page.click('[data-draft-edit="0"]')
        page.select_option('[data-answer]', 'B')
        page.click('[data-apply]')
        expect(page.locator('.blind-result')).to_have_count(1)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        page.click('#quizCommit')
        page.click('[data-proceed]')
        expect(page.locator('#savedBankTitle')).to_contain_text('2 道')
        assert r.get('admin/quizbank')['bank']['choice'][0]['answer']=='B'
        page.close()


def mandatory_review(browser, teacher, base):
    r = Room(teacher)
    r.join(A)
    with model_fixture() as model:
        r.admin('model', model.config)
        r.bank({'short':[dict(q='如何评估',ref='检查两项数据')]})
        r.publish(dict(counts={'short':1},scores={'short':10},mode='seq'))
        r.submit()
        r.close()
        p = r.pg('/ops?room={room}#quiz/review')
        p.click('#nextQuiz')
        model.mode='truncated'
        p.click('[data-assist]')
        expect(p.locator('dialog[open]')).to_contain_text('输出已达长度上限')
        expect(p.locator('[data-adopt]')).not_to_be_visible()
        model.mode='disagreement'
        p.click('[data-assist]')
        expect(p.locator('[data-verify=true]')).to_contain_text('重算为 5 分')
        expect(p.locator('[data-verify=true]')).to_contain_text('未匹配到作答原文')
        expect(p.locator('.review-proposal')).not_to_contain_text('未出现的句子')
        p.click('[data-adopt]')
        expect(p.locator('[data-quiz-score]')).to_have_value('')
        p.click('[data-use="1"]')
        p.click('[data-proceed]')
        expect(p.locator('[data-quiz-score]')).to_have_value('5')
        assert r.own()['quiz']['myScore'] is None
        p.click('#reviewSave')
        expect(p.locator('#examPending')).to_have_text('0')
        assert r.own()['quiz']['myScore']==5
        p.close()



def review_cues(browser, teacher, base):
    r = Room(teacher)
    page = r.pg('/ops?room={room}#quiz/bank', mobile=True)
    given = '甲登记80人到场60人，乙登记20人到场10人。按总人数计算。'
    data = dict(
        choice=[dict(q=given+'\n总体到场率为多少？', options=['50%','70%','65%','75%'], answer='B')],
        judge=[dict(q='若两组到场率有差异，即可证明提醒导致提升。', answer='对'),
               dict(q='到场人数可以大于会场容量吗？', answer='错')],
        blank=[dict(q=given+'\n总体到场率为____%。', answer='70')],
    )
    page.set_input_files('#quizFile',dict(name='自测.json',mimeType='application/json',buffer=json.dumps(data).encode()))
    expect(page.locator('[data-cue]')).to_have_count(3)
    page.click('#examIssues')
    expect(page.locator('#examPreviewList .exam-bank-row')).to_have_count(3)
    expect(page.locator('#examPreviewList')).to_contain_text('因果推断')
    page.click('#quizCommit')
    expect(page.locator('dialog[open]')).to_contain_text('已核对 3 道题')
    page.keyboard.press('Escape')
    assert not r.get('admin/quizbank')['bank']['choice']
    page.click('#examIssues')
    page.click('[data-draft-remove="3"]')
    expect(page.locator('[data-cue]')).to_have_count(1)
    expect(page.locator('#examPreviewList')).not_to_contain_text('材料和答案相同')
    page.close()


if __name__=='__main__':
    check(blind_attempt, mandatory_review, review_cues)
