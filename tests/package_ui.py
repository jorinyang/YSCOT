"""Exercise both preview paths and an actual portable assignment round trip."""
from pathlib import Path
from tempfile import TemporaryDirectory
from scenario import Room, A, expect, check
from package_flow import Package
from model_fixture import model_fixture, ASSIGNMENT
from ui_smoke import fits
import json


def outlines(browser,teacher,base):
    r=Room(teacher)
    with model_fixture() as m:
        r.admin('model',m.config)
        p=r.pg('/packages?room={room}',mobile=True)
        if p.locator('#builder').is_hidden():
            p.click('#newPackage')
        p.click('[data-kind=singleForm]')
        expect(p.locator('#pkgModel')).to_contain_text('studio-test')
        n=lambda:len(r.get('packages')['packages'])
        prior=n()
        p.fill('#content','排版素材第一段\n\n排版素材第二段')
        for mode in ['bad','empty','unavailable']:
            m.mode=mode
            p.click('#ai')
            expect(p.locator('dialog[open]')).to_contain_text('未得到合格大纲')
            expect(p.locator('dialog[open]')).to_contain_text('排版素材第二段')
            assert n()==prior
            fits(p)
            p.keyboard.press('Escape')
            expect(p.locator('#aimsg')).to_contain_text('已放弃')
        m.mode='bad'
        p.click('#ai')
        p.click('[data-accept-outline]')
        expect(p.locator('#aimsg')).to_contain_text('已保存原文排版')
        assert n()==prior+1
        item=r.get('packages')['packages'][0]
        assert item['title'].startswith('原文排版')
        assert r.get('package',pkg=item['id'])['meta']['origin']=='original'
        m.mode='bad'
        p.click('#ai')
        expect(p.locator('dialog[open]')).to_contain_text('未得到合格大纲')
        m.mode='good'
        p.click('[data-try-again]')
        expect(p.locator('dialog[open]')).to_contain_text('大纲已通过格式检查')
        assert n()==prior+1
        p.click('[data-accept-outline]')
        expect(p.locator('#aimsg')).to_contain_text('生成完成')
        assert n()==prior+2
        # The server also rejects implicit adoption and makes retries idempotent.
        m.mode='empty'
        preview=r.post('packages/ai',dict(content='手工核对本次排版'))
        body=dict(previewId=preview['previewId'],action='save')
        r.post('generate/confirm',body,400)
        assert n()==prior+2
        receipt=r.post('generate/confirm',dict(body,useOriginal=True))
        assert receipt==r.post('generate/confirm',dict(body,useOriginal=True))
        assert n()==prior+3
        p.close()


def roundtrip(browser,teacher,base):
    r=Room(teacher)
    pkg=Package(r)
    r.join(A)
    source=dict(ASSIGNMENT,goal='学习目标原文',reference='内部参考示范')
    pkg.save('homework',[source])
    p=r.pg('/package-edit?room={room}&pkg='+pkg.id+'&type=homework',mobile=True)
    expect(p.locator('[data-field=reference]')).to_have_value(source['reference'])
    expect(p.locator('[data-criterion=pts]').nth(1)).to_have_value('8')
    p.locator('[data-criterion=desc]').first.fill('编辑后的给分依据')
    p.click('#save')
    expect(p.locator('#msg')).to_contain_text('已保存')
    with TemporaryDirectory(prefix='yscot-template-') as tmp:
        file=Path(tmp)/'homework.json'
        with p.expect_download() as pending:
            p.click('[data-export-template]')
        pending.value.save_as(file)
        t=json.loads(file.read_text('utf-8-sig'))['task']
        assert t['reference']==source['reference'] and t['rubric'][0]['desc']=='编辑后的给分依据'
        assert [c['pts'] for c in t['rubric']]==[6,8,6]
        p.click('#applyHw')
        p.click('[data-ok]')
        expect(p.locator('#applyMsg')).to_contain_text('已应用')
        p.click('#applyHw')
        expect(p.locator('[data-pkg-block]')).to_contain_text('无变化')
        expect(p.locator('[data-ok]')).to_be_disabled()
        p.keyboard.press('Escape')
        assert r.get('admin/tasks')['tasks'][0]['rubric']==t['rubric']
        assert '内部参考示范' not in json.dumps(r.own(),ensure_ascii=False)
        p.set_input_files('[data-import-template]',file)
        expect(p.locator('.part')).to_have_count(2)
        p.locator('.part[open] [data-field=title]').last.fill('另用课程')
        p.click('#save')
        expect(p.locator('#msg')).to_contain_text('已保存')
        assert pkg.get()['homework'][1]['rubric']==t['rubric']
        fits(p)
        other=Room(teacher)
        q=other.pg('/ops?room={room}#tasks')
        q.locator('[data-do=template]').first.click()
        q.set_input_files('dialog[open] input[type=file]',file)
        expect(q.locator('[data-preview]')).to_contain_text(source['title'])
        q.click('[data-add]')
        expect(q.locator('[data-field=reference]')).to_have_value(source['reference'])
        q.click('#hwTaskSave')
        expect(q.locator('#hwMessage')).to_contain_text('已保存')
        final=other.get('admin/tasks')['tasks'][0]
        assert all(final[k]==t[k] for k in ['rubric','title','goal','deliverable','reference','acceptance','requirements'])
        q.close()
    p.close()


if __name__=='__main__':
    check(outlines,roundtrip)
