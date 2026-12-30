"""Mobile and desktop workflow tests. Uses a loopback classroom and a deterministic model double."""
import argparse
import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory

from ui_smoke import MOBILE, DESKTOP, ROOT, fixture, new_page, post, fits, errors, expect, sync_playwright
from model_fixture import model_fixture


def teacher_tab(browser,base,model):
    ctx=browser.new_context(base_url=base,locale='zh-CN',accept_downloads=True)
    assert ctx.request.post('/auth/local',data={'password':'demo'}).ok
    post(ctx,'model',model.config)
    return ctx


def student_tab(browser,base):
    ctx=browser.new_context(base_url=base,locale='zh-CN',has_touch=True)
    p=new_page(ctx,True)
    p.goto('/join?room=K7P2')
    p.fill('#name','课堂示例')
    p.fill('#tail','1555')
    p.click('#enter')
    expect(p.locator('#hwList')).to_be_visible()
    return ctx,p


def assignment(browser):
    with fixture() as base, model_fixture() as model, TemporaryDirectory() as tmp:
        teacher=teacher_tab(browser,base,model)
        p=new_page(teacher)
        p.goto('/ops?room=K7P2#tasks')
        p.click('[data-do=template]')
        p.click('[data-tpl="1"]')
        p.click('[data-add]')
        p.fill('[data-hw-title]','复算到场率')
        expect(p.locator('#hwPoints')).to_contain_text('20 分')
        p.reload()
        expect(p.locator('[data-hw-title]')).to_have_value('复算到场率')
        with p.expect_download() as export:
            p.click('[data-do=download]')
        file=Path(tmp)/'assignment.json'
        export.value.save_as(file)
        template=json.loads(file.read_text('utf8'))
        assert template['task']['title']=='复算到场率' and 'id' not in template['task']
        p.click('[data-do=template]')
        p.set_input_files('dialog[open] input[type=file]',file)
        expect(p.locator('[data-preview]')).to_contain_text('复算到场率')
        p.keyboard.press('Escape')
        p.click('[data-do=generate]')
        p.fill('[data-source]','课堂演练的方法和检验')
        model.mode='bad'
        p.click('[data-generate]')
        expect(p.locator('dialog[open]>.st-feedback')).to_contain_text('JSON')
        model.mode='good'
        p.click('[data-generate]')
        expect(p.locator('[data-preview]')).to_contain_text('设计一次演练')
        p.click('[data-add]')
        p.set_viewport_size(MOBILE)
        fits(p)
        p.locator('[data-criterion="pts"]').first.fill('8')
        expect(p.locator('#hwPoints')).to_contain_text('22 分')
        p.click('[data-do=preview]')
        expect(p.locator('dialog[open] .st-preview')).to_contain_text('22 分')
        p.keyboard.press('Escape')
        p.click('#hwTaskSave')
        p.click('[data-proceed]')
        expect(p.locator('#hwMessage')).to_contain_text('已保存')
        print('PASS  Template round trip, editing, reload and explicit generation after malformed response')
        ctx,s=student_tab(browser,base)
        s.locator('.work-brief summary').last.click()
        expect(s.locator('.work-weight').last).to_contain_text('验证')
        s.locator('.work-writing summary').last.click()
        s.locator('[data-outline]').last.click()
        s.reload()
        expect(s.locator('[data-note]').last).to_have_value(re.compile('1. 写清'))
        attachments=[{'name':n+'.md','mimeType':'text/plain','buffer':b'demo'} for n in ['任务记录','证据']]
        s.locator('[data-hw]').last.set_input_files(attachments)
        s.locator('[data-unstage]').first.click()
        expect(s.locator('.work-file')).to_have_count(1)
        s.locator('[data-hw]').last.set_input_files(attachments)
        expect(s.locator('.work-file')).to_have_count(2)
        hits=[]
        s.on('request',lambda r: hits.append(r.url) if '/api/upload?' in r.url else None)
        s.route('**/api/upload?*',lambda route: route.abort() if len(hits)==2 else route.continue_())
        s.click('#hwConfirm')
        s.click('[data-ok]')
        expect(s.locator('#hwToast')).to_contain_text('未成功')
        expect(s.locator('.stat.ok')).to_have_count(0)
        s.click('#hwConfirm')
        s.click('[data-ok]')
        expect(s.locator('.stat.ok')).to_contain_text('2 个附件')
        expect(s.locator('.work-receipt')).to_contain_text('证据.md')
        expect(s.locator('.work-receipt')).to_contain_text('任务记录.md')
        expect(s.locator('.work-receipt')).to_contain_text('首次提交')
        expect(s.locator('.work-receipt')).to_contain_text('正文摘录')
        assert len(hits)==3
        fits(s)
        print('PASS  Text outline and two attachments. Failed second upload left the first token available for retry')
        p.goto('/grader?room=K7P2')
        p.fill('#gradeQuery','1555')
        p.select_option('#gradeFilter','pending')
        p.click('[data-person]:visible')
        p.click('[data-assist]')
        p.wait_for_selector('[data-adopt]')
        p.click('[data-adopt]')
        expect(p.locator('[data-score-total]')).to_have_value('11')
        p.locator('[data-item-score]').first.fill('6')
        expect(p.locator('[data-score-total]')).to_have_value('13')
        p.click('[data-ovr]')
        expect(p.locator('[data-grade-msg]')).to_contain_text('已保存')
        p.click('#closeDetail')
        p.click('#homeworkSettings')
        expect(p.locator('[data-hw-step=intake]')).to_have_attribute('aria-pressed','true')
        p.click('#hwOpenBtn')
        p.click('dialog [data-proceed]')
        expect(p.locator('#hwLabel')).to_contain_text('未开放')
        s.evaluate('refresh()')
        expect(s.locator('#hwTitle')).to_have_text('作业记录')
        expect(s.locator('.work-receipt')).to_contain_text('复现记录')
        expect(s.locator('.stat.ok')).to_contain_text('13 / 22')
        expect(s.locator('#hwConfirm')).to_be_hidden()
        p.set_viewport_size(DESKTOP)
        p.goto('/grader?room=K7P2')
        p.click('#aiRescore')
        model.mode='bad-once'
        sent=len(model.seen)
        first=p.locator('.grade-candidate').first
        first.locator('summary').click()
        first.locator('textarea').fill('保留的脱敏摘录')
        p.click('dialog[open] [data-assist]')
        expect(p.locator('dialog[open] [data-progress]')).to_contain_text('已生成 7 份，1 份未完成')
        assert len(model.seen)==sent+8
        expect(first.locator('textarea')).to_have_value('保留的脱敏摘录')
        expect(first.locator('[data-result]')).to_contain_text('JSON')
        expect(p.locator('[data-pick]:checked')).to_have_count(1)
        expect(p.locator('[data-pick]:disabled')).to_have_count(7)
        expect(p.locator('#proposedCount')).to_have_text('7')
        p.get_by_role('button', name='仅重试未完成的 1 份').click()
        expect(p.locator('dialog[open] [data-progress]')).to_contain_text('已生成 1 份，0 份未完成')
        assert len(model.seen)==sent+9 and model.seen[-1]['content']=='保留的脱敏摘录'
        expect(p.locator('#proposedCount')).to_have_text('8')
        print('PASS  One malformed result preserved seven drafts and retried just the reviewed excerpt')
        p.click('[data-check]')
        p.locator('.grade-choice').first.click()
        expect(p.locator('[data-adopt]')).to_be_visible()
        p.click('#closeDetail')
        expect(p.locator('#confirmedCount')).to_have_text('28')
        print('PASS  Manual adjustment, confirmed feedback after closing, eight drafts leave all other grades alone')
        row=p.locator('#subs tr').filter(has_text='课堂示例')
        row.locator('[data-del]').click()
        p.click('[data-proceed]')
        expect(row).to_have_count(0)
        p.goto('/ops?room=K7P2#history')
        p.click('[data-tab-hist=submissions]')
        p.fill('#histQuery','1555')
        p.locator('[data-history-index]').first.click()
        expect(p.locator('dialog[open]')).to_contain_text('写清')
        assert p.locator('dialog[open] a').count()==2
        assert teacher.request.get(p.locator('dialog[open] a').first.get_attribute('href')).body()==b'demo'
        print('PASS  Removed submission remains archived with its source text, grade and both original files')
        ctx.close()
        teacher.close()


WORKBOOK = r"""async () => {
  await ensureXLSX();
  const raw=await (await fetch('/assets/yscot-quiz.xlsx')).arrayBuffer();
  const wb=XLSX.read(raw,{type:'array'});
  const list=wb.SheetNames;
  const data={
    '选择题':[['何时核对交付物？','提交前','离场后','一周后','不需要','A','提交前检查']],
    '判断题':[['提交前应该检查结果','也许','请核对结果'],['提交前应该检查结果','对','请核对结果']],
    '填空题':[['应当先确定____','目标','从目标开始']],
    '简答题':[['如何验证演练任务？','同伴复现','过程和证据各占一半']]
  };
  for (const [key,values] of Object.entries(data)) {
    const sheet=wb.Sheets[key];
    XLSX.utils.sheet_add_aoa(sheet,values,{origin:'A2'});
  }
  const result=YSBank.fromSheet(wb);
  const file=new File([XLSX.write(wb,{type:'array',bookType:'xlsx'})],'演练试题.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const dt=new DataTransfer();dt.items.add(file);
  const inp=document.querySelector('#quizFile');
  inp.files=dt.files;inp.dispatchEvent(new Event('change'));
  return {list,rows:result.list.length,first:result.list[0].q};
}"""

def lost_receipt(browser):
    """Deliver the POST to the application, then discard only its response."""
    from urllib.parse import urlencode
    with fixture() as url, model_fixture() as model:
        teacher=teacher_tab(browser,url,model)
        c,s=student_tab(browser,url)
        s.locator('.work-writing summary').first.click()
        note=s.locator('[data-note]').first
        task=note.get_attribute('data-note')
        ident='课堂示例|1555'
        batches=[]
        uploaded=[]
        s.on('request',lambda r: uploaded.append(1) if '/api/upload?' in r.url else None)

        def detail():
            state=teacher.request.get('/api/admin/state?room=K7P2&view=grading').json()
            return next(row for row in state['submissions'] if row['studentKey']==ident and row['task']==task)

        def submit(lost=False):
            def reply(route):
                batches.append(route.request.post_data_json['batch'])
                if lost:
                    r=route.fetch()
                    assert r.ok,r.status
                    route.abort()
                else:
                    route.continue_()
            s.route('**/api/homework?*',reply,times=1)
            s.click('#hwConfirm')
            s.click('[data-ok]')
            if lost:
                expect(s.locator('#hwToast')).to_contain_text('未成功')
                expect(s.locator('#hwConfirm')).to_be_enabled()
            else:
                expect(s.locator('#hwConfirm')).to_be_disabled()
                expect(s.locator('.stat.ok').first).to_be_visible()

        def attach(content):
            s.locator('[data-hw]').first.set_input_files({'name':'记录.txt','mimeType':'text/plain','buffer':content})

        note.fill('首次提交')
        attach(b'one')
        submit(True)
        assert detail()['note']=='首次提交'
        first=detail()['revision']
        submit()
        assert detail()['revision']==first and batches[-1]==batches[-2] and len(uploaded)==1
        note.fill('同一份材料')
        attach(b'two')
        submit(True)
        note.fill('修改了补充说明')
        submit()
        assert detail()['note']=='修改了补充说明' and batches[-1]!=batches[-2] and len(uploaded)==3
        note.fill('同名文件换版本')
        attach(b'old')
        submit(True)
        attach(b'new')
        submit()
        q=urlencode({'room':'K7P2','key':ident,'task':task,'i':0})
        assert teacher.request.get('/api/file?'+q).body()==b'new'
        assert batches[-1]!=batches[-2] and len(uploaded)==5
        h=teacher.request.get('/api/admin/history?room=K7P2').json()
        assert len([x for x in h['submissions'] if x['key']==ident+'||'+task])==4
        c.close()
        teacher.close()
        print('PASS  Lost receipt, unchanged retry, amended text and same-name attachment replacement preserve the right versions')


def examination(browser):
    with fixture() as base, model_fixture() as model, TemporaryDirectory() as tmp:
        teacher=teacher_tab(browser,base,model)
        p=new_page(teacher)
        p.goto('/ops?room=K7P2#quiz/bank')
        p.wait_for_selector('#savedQuestions .exam-bank-row')
        with p.expect_download() as download:
            p.click('#quizTpl')
        file=Path(tmp)/'quiz.xlsx'
        download.value.save_as(file)
        assert file.read_bytes()==(ROOT/'templates/assets/yscot-quiz.xlsx').read_bytes()
        p.set_input_files('#quizFile',file)
        expect(p.locator('#bankNotice')).to_contain_text('没有读到题目')
        result=p.evaluate(WORKBOOK)
        assert result['list']==['填写说明','选择题','判断题','填空题','简答题'] and result['rows']==5
        expect(p.locator('#examPreviewTitle')).to_contain_text('1 道需处理')
        expect(p.locator('[data-issue=true]').first).to_contain_text('第 2 行')
        expect(p.locator('#quizCommit')).to_be_disabled()
        p.click('[data-draft-edit="1"]')
        p.select_option('[data-answer]','对')
        p.click('[data-apply]')
        p.click('#examDedupe')
        p.click('[data-proceed]')
        expect(p.locator('#examPreviewTitle')).to_contain_text('4 道 · 0 道需处理')
        p.reload()
        p.wait_for_selector('#examPreview')
        p.click('[data-mode=replace]')
        p.click('#quizCommit')
        p.click('[data-proceed]')
        expect(p.locator('#savedBankTitle')).to_contain_text('4 道')
        print('PASS  Blank workbook, original five sheets, real XLSX corrections, duplicates, reload, atomic replacement')
        p.set_viewport_size(MOBILE)
        p.click('#toPlan')
        p.click('#paperPresets [data-preset="1"]')
        expect(p.locator('#quizPublish')).to_be_disabled()
        p.click('#adjustStock')
        expect(p.locator('#planCount')).to_have_text('4')
        expect(p.locator('#planPoints')).to_have_text('19')
        p.click('#previewPaper')
        expect(p.locator('dialog[open] .exam-answer').first).not_to_be_visible()
        p.click('[data-show-key]')
        expect(p.locator('dialog[open] .exam-answer').first).to_be_visible()
        fits(p)
        p.keyboard.press('Escape')
        with p.expect_download() as dl:
            p.click('#savePaperTpl')
        tpl=Path(tmp)/'paper.json'
        dl.value.save_as(tpl)
        p.fill('#qs-blank','5')
        p.evaluate('refresh()')
        expect(p.locator('#planPoints')).to_have_text('20')
        p.set_input_files('#paperTpl',tpl)
        expect(p.locator('#planPoints')).to_have_text('19')
        expect(p.locator('#quizPublish')).to_be_disabled()
        p.click('#saveRoomPlan')
        expect(p.locator('#quizPublish')).to_be_enabled()
        p.click('#quizPublish')
        p.click('[data-proceed]')
        expect(p.locator('#examTitle')).to_have_text('考试进行中')
        fits(p)
        print('PASS  Stock warnings, sample paper, weights, template round trip and random publish on mobile')
        ctx,s=student_tab(browser,base)
        s.locator('.q-opt').first.click()
        s.locator('.q-opt').nth(4).click()
        s.fill('[data-blank]','目标')
        s.fill('[data-short]','请同学独立复现，比较目标与实际。')
        s.reload()
        expect(s.locator('#quizProgress')).to_contain_text('4 / 4')
        s.click('#quizSubmit')
        s.click('[data-ok]')
        expect(s.locator('#quizMsg')).to_contain_text('复核')
        p.evaluate('refresh()')
        expect(p.locator('#examPending')).to_have_text('1')
        rpt=new_page(teacher)
        rpt.goto('/report?room=K7P2')
        rpt.click('[data-report=quiz]')
        expect(rpt.locator('body')).to_contain_text('待阅卷')
        p.click('#quizClose')
        p.click('[data-proceed]')
        expect(p.locator('#examTitle')).to_have_text('收卷待复核')
        p.click('#nextQuiz')
        copied=p.locator('[data-copy=answer]').first
        copied.fill('本题答卷脱敏副本')
        sent=len(model.seen)
        model.mode='bad-once'
        p.click('[data-assist]')
        expect(p.locator('dialog[open]>.st-feedback')).to_contain_text('JSON')
        expect(copied).to_have_value('本题答卷脱敏副本')
        expect(p.locator('[data-adopt]')).to_have_count(0)
        assert len(model.seen)==sent+1
        p.click('[data-assist]')
        p.wait_for_selector('[data-adopt]')
        assert len(model.seen)==sent+2 and model.seen[-1]['criteria'][0]['answer']=='本题答卷脱敏副本'
        p.click('[data-adopt]')
        p.locator('[data-quiz-score]').last.fill('80')
        expect(p.locator('#reviewSave')).to_be_disabled()
        p.locator('[data-quiz-score]').last.fill('8')
        expect(p.locator('#reviewSum')).to_contain_text('17 / 19')
        p.click('#reviewSave')
        expect(p.locator('#examPending')).to_have_text('0')
        s.evaluate('refresh()')
        expect(s.locator('.exam-receipt')).to_contain_text('17')
        s.click('.exam-feedback summary')
        expect(s.locator('.exam-feedback')).to_contain_text('补充结果')
        fits(s)
        p.click('#quizInsights')
        expect(p.locator('.exam-insight')).to_have_count(4)
        expect(p.locator('.exam-insight').first).to_contain_text('80%')
        p.keyboard.press('Escape')
        print('PASS  Restored answers, pending status, review validation, edited feedback, per-question analysis')
        p.set_viewport_size(DESKTOP)
        p.click('.exam-actions summary')
        p.click('#quizClear')
        p.click('[data-proceed]')
        expect(p.locator('#examTitle')).to_have_text('准备考试')
        p.click('[data-tab=history]')
        p.click('[data-tab-hist=quizzes]')
        p.locator('[data-history-index]').first.click()
        p.fill('[data-search]','1555')
        p.click('[data-hist-student]')
        expect(p.locator('dialog[open]')).to_have_count(2)
        expect(p.locator('dialog[open]').last).to_contain_text('17 / 19')
        assert p.locator('#reviewSave').count()==0
        p.keyboard.press('Escape')
        expect(p.locator('dialog[open]')).to_have_count(1)
        p.keyboard.press('Escape')
        expect(p.locator('dialog[open]')).to_have_count(0)
        p.click('[data-tab=quiz]')
        p.click('[data-step=bank]')
        p.click('#quizGen')
        p.fill('[data-source]','培训活动前应确定目标，课后进行复核与演练。')
        p.click('[data-generate]')
        expect(p.locator('#examPreviewTitle')).to_contain_text('5 道')
        expect(p.locator('#savedBankTitle')).to_contain_text('4 道')
        p.click('#quizCommit')
        expect(p.locator('dialog[open]')).to_contain_text('尚未试做')
        p.click('[data-proceed]')
        expect(p.locator('#savedBankTitle')).to_contain_text('9 道')
        p.click('[data-proceed]')
        p.click('#quizManual')
        p.click('dialog[open] [data-type=short]')
        p.fill('[data-question]','请写出自己的复盘方法')
        p.fill('[data-answer]','总结、对照、改进')
        p.click('[data-apply]')
        p.click('#quizCommit')
        expect(p.locator('#savedBankTitle')).to_contain_text('10 道')
        print('PASS  Read-only archive, model questions only after approval and manual question drafting')
        ctx.close()
        teacher.close()

def trial_materials(browser):
    """Use only material downloaded from the public demo, with no model configured."""
    with fixture() as base, TemporaryDirectory() as tmp:
        guest=browser.new_context(base_url=base,locale='zh-CN',accept_downloads=True)
        demo=new_page(guest)
        calls=[]
        demo.on('request',lambda r:calls.append(r.url) if '/api/' in r.url or r.url.endswith('.mp4') else None)
        demo.goto('/demo#practice')
        expect(demo.locator('.seats i')).to_have_count(100)
        expect(demo.locator('.seats .attended')).to_have_count(81)
        for width in [320,390,745,1440]:
            demo.set_viewport_size({'width':width,'height':844})
            fits(demo)
        for val,ok in [('82.5','false'),('75','false'),('81','true')]:
            demo.click('[data-rate="'+val+'"]')
            expect(demo.locator('#result')).to_have_attribute('data-ok',ok)
        toggle=demo.locator('#trialReview summary')
        toggle.scroll_into_view_if_needed()
        toggle.click()
        expect(demo.locator('#trialReview')).to_have_js_property('open',True)
        demo.evaluate('window.YS.copy=async v=>{ window.copied=v;return true; }')
        for item in ('partial','strong','reviewFocus'):
            demo.click('[data-copy='+item+']')
            assert demo.evaluate('window.copied')==demo.locator('#'+item).text_content()
        for key in ('assignment','bank','paper','brief'):
            with demo.expect_download() as dl:
                demo.click('a[href="/assets/trial-'+key+'.json"]')
            target=Path(tmp)/(key+'.json')
            dl.value.save_as(target)
            assert target.read_bytes()==(ROOT/'templates/assets'/('trial-'+key+'.json')).read_bytes()
        assert not calls, calls
        expect(demo.locator('video')).to_have_count(0)
        if demo.evaluate("document.createElement('video').canPlayType('video/mp4; codecs=\"avc1.640028\"')"):
            demo.locator('a.film').first.click()
            clip=demo.locator('video').first
            demo.wait_for_function("document.querySelector('video')?.currentTime > 0")
            clip.evaluate("v=>v.pause()")
            assert 76 <= clip.evaluate("v=>v.duration") < 77
            assert clip.evaluate("v=>v.currentSrc.endsWith('/assets/assessment.mp4') && v.readyState>=2 && !v.error")
        guest.close()
        print('PASS  Local trial, answers and three downloads before any video transfer. Playback on demand')
        teacher=browser.new_context(base_url=base,locale='zh-CN')
        assert teacher.request.post('/auth/local',data={'password':'demo'}).ok
        p=new_page(teacher)
        p.goto('/ops?room=K7P2#tasks')
        p.click('[data-do=template]')
        expect(p.locator('dialog[open] a[href="/demo#practice"]')).to_be_visible()
        p.set_input_files('dialog[open] input[type=file]',Path(tmp)/'assignment.json')
        expect(p.locator('[data-preview]')).to_contain_text('到场率复盘')
        p.click('[data-add]')
        expect(p.locator('#hwPoints')).to_contain_text('20 分')
        p.click('#hwTaskSave')
        p.click('[data-proceed]')
        expect(p.locator('#hwMessage')).to_contain_text('已保存')
        p.click('[data-tab="quiz"]')
        p.click('[data-step="bank"]')
        expect(p.locator('#exam-bank a[href="/demo#practice"]')).to_be_visible()
        p.set_input_files('#quizFile',Path(tmp)/'bank.json')
        expect(p.locator('#examPreviewTitle')).to_contain_text('16 道 · 0 道需处理')
        p.click('[data-mode=replace]')
        p.click('#quizCommit')
        p.click('[data-proceed]')
        expect(p.locator('#savedBankTitle')).to_contain_text('16 道')
        p.click('#toPlan')
        p.set_input_files('#paperTpl',Path(tmp)/'paper.json')
        expect(p.locator('#quizMode')).to_have_value('seq')
        expect(p.locator('#planCount')).to_have_text('8')
        expect(p.locator('#planPoints')).to_have_text('40')
        expect(p.locator('#quizPublish')).to_be_disabled()
        p.click('#saveRoomPlan')
        expect(p.locator('#quizPublish')).to_be_enabled()
        p.click('#quizPublish')
        p.click('[data-proceed]')
        expect(p.locator('#examTitle')).to_have_text('考试进行中')
        ctx,s=student_tab(browser,base)
        expect(s.locator('.q-opt')).to_have_count(16)
        for index in (1,6,8,12,15):
            s.locator('.q-opt').nth(index).click()
        for i,value in enumerate(['45','19']):
            s.locator('[data-blank]').nth(i).fill(value)
        s.fill('[data-short]','不能等权，因为报名人数不同。全场为 (36+45)/(40+60) = 81%。')
        s.click('#quizSubmit')
        s.click('[data-ok]')
        expect(s.locator('#quizMsg')).to_contain_text('复核')
        p.evaluate('refresh()')
        expect(p.locator('#examPending')).to_have_text('1')
        p.click('#quizClose')
        p.click('[data-proceed]')
        p.click('#nextQuiz')
        p.locator('[data-quiz-score]').last.fill('0')
        expect(p.locator('#reviewSum')).to_contain_text('28 / 40')
        p.locator('[data-quiz-score]').last.fill('12')
        expect(p.locator('#reviewSum')).to_contain_text('40 / 40')
        p.click('#reviewSave')
        expect(p.locator('#examPending')).to_have_text('0')
        s.evaluate('refresh()')
        expect(s.locator('.exam-receipt')).to_contain_text('40')
        ctx.close()
        teacher.close()
        print('PASS  Imported trial assignment, 16 questions and 8-question paper. Student earned 28 + 12 = 40')


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--browser',choices=['chromium','webkit'],default='chromium')
    parser.add_argument('--executable')
    args=parser.parse_args()
    with sync_playwright() as p:
        b=getattr(p,args.browser).launch(executable_path=args.executable)
        assignment(b)
        lost_receipt(b)
        examination(b)
        trial_materials(b)
        b.close()
        assert not errors,errors
