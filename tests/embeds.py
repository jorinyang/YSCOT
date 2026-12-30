"""One deck on the application origin and one on a different local origin."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from scenario import expect,check,Room


def deck(browser,teacher,base):
    html='<!doctype html><body>'+''.join(
        f'<script src="{base}/embed.js" data-room="k7p2" data-widget="{kind}" data-height="440"></script>'
        for kind in ['poll','buzz','quiz','groups'])+'</body>'
    paths=[]
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def do_GET(self):
            paths.append(self.path)
            self.send_response(200 if self.path=='/' else 404)
            self.send_header('Content-Type','text/html; charset=utf-8')
            self.end_headers()
            self.wfile.write(html.encode())
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
        thread=Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            ctx=browser.new_context(base_url=base)
            r=Room(ctx,code='K7P2')
            p=r.pg('http://127.0.0.1:%s/'%server.server_port)
            def verify():
                for i,kind in enumerate(['poll','buzz','quiz','groups']):
                    el=p.locator(f'[data-yscot-widget="{kind}"]')
                    embed=el.locator('iframe')
                    expect(embed).to_have_attribute('src',f'{base}/embed?room=K7P2&widget={kind}')
                    expect(embed).to_have_attribute('title','弈策 · '+['现场投票','抢答','答题进度','小组积分'][i]+' · K7P2')
                    body=el.frame_locator('iframe').locator('#body')
                    expect(body).to_contain_text(['AI','未开启','45 / 60','星火'][i])
                    expect(el.locator('[role=status]')).to_be_hidden()
                    assert round(embed.bounding_box()['height'])==440
            verify()
            assert not any(path.startswith('/embed') for path in paths)
            p.goto(base+'/embed?room=K7P2&widget=quiz')
            p.set_content(html.replace(base+'/embed.js','/embed.js'))
            verify()
            p.route('**/api/screen?*',lambda route:route.fulfill(status=503,json={'error':'连接中断'}))
            p.goto('http://127.0.0.1:%s/'%server.server_port)
            expect(p.locator('[data-yscot-widget=poll] [role=status]')).to_contain_text('暂时无法显示')
            expect(p.locator('[data-yscot-widget=poll] a')).to_have_attribute('href',base+'/embed?room=K7P2&widget=poll')
            p.unroute('**/api/screen?*')
            verify()
            ctx.close()
        finally:
            server.shutdown();thread.join(timeout=3)


if __name__=='__main__':
    check(deck)
