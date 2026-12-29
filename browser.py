"""Run the same interaction tests on a staged project subpath and the published site."""
import argparse
import csv
import io
import subprocess
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import sys
import tempfile
from threading import Thread
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parent))
from release import WEB, ROOT, get
from reference import check as geometry_check, reference


def edit(page,job):
    for name in ('dip','azimuth','offset','thickness','uncertainty'):
        page.locator('#'+name).fill(str(job[name]))
    lines=[','.join(map(str,row)) for row in job['survey']]
    page.locator('#survey').fill('\n'.join(lines))
    page.locator('#apply').click()
    expect(page.locator('#editor')).not_to_be_visible()


def same_csv(web,cli,data):
    # Analytic solvers may differ by a few ulps across JS engines.
    def rows(data):
        return csv.reader(io.StringIO(data.decode('utf-8-sig')))
    table=rows(web)
    assert next(table)==['band','component','from_md_m','to_md_m','length_m','type']
    for band in ('nominal','possible','certain'):
        for i,(a,b) in enumerate(data[band]['intervals'],start=1):
            name,index,start,end,length,kind=next(table)
            assert (name,index,kind)==(band,str(i),'touch' if a==b else 'interval')
            for actual,expected in ((start,a),(end,b),(length,b-a)):
                assert abs(float(actual)-expected)<1e-7
    assert next(table,None) is None
    for a,b in zip(rows(web),rows(cli),strict=True):
        for x,y in zip(a,b,strict=True):
            if x!=y:
                assert abs(float(x)-float(y))<1e-7,(x,y)


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def check(browser,url,w,h,out):
    errors=[]
    seen=set()

    def open_page():
        page=browser.new_page(viewport=dict(width=w,height=h),has_touch=w<=390)
        page.set_default_timeout(10000)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text) if m.type in ('warning','error') else None)
        page.on('requestfailed',lambda r:errors.append(r.url) if r.failure!='net::ERR_ABORTED' else None)
        page.on('response',lambda r:seen.add(r.url) if r.ok or r.status==304 else errors.append(str(r.status)))
        return page,page.locator

    page,L=open_page()

    def click(id):
        L('#'+id).click()

    def layout():
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not errors,errors

    example=json.loads((ROOT/'examples/fold.json').read_bytes())

    def view(job,shift=0):
        expected=reference({**job,'offset':job['offset']+shift})['nominal']
        expect(L('#value')).to_have_text(f"{expected['length']:.3f}")
        expect(L('#rows tr')).to_have_count(len(expected['intervals']))
        if not expected['intervals']:
            expect(L('#empty')).to_be_visible()
        expect(L('#chart')).to_be_visible()
        assert L('#chart').evaluate('e=>e.querySelectorAll("path,polyline,line").length>0')
        assert 'NaN' not in L('#chart').inner_html()
        assert 'Infinity' not in L('#chart').inner_html()
        layout()

    def ready():
        expect(L('#shift')).to_have_value('0')
        view(example)

    def download(id):
        page.wait_for_timeout(180)
        with page.expect_download() as d:
            L('#'+id).press('Enter') if id=="input" else click(id)
        return d.value.path().read_bytes()

    def verify(job):
        with tempfile.TemporaryDirectory() as tmp:
            j=Path(tmp)/'input.json'
            j.write_bytes(download('input'))
            data=json.loads(download('report'))
            assert data['job']==json.loads(j.read_bytes())==job
            assert geometry_check(data)
            def cli(op):
                return subprocess.check_output(['node','cli.mjs',op,j],cwd=ROOT)
            other=json.loads(cli('plan'))
            assert other['job']==job
            assert geometry_check(other)
            same_csv(download('csv'),cli('csv'),data)

    page.goto(url,wait_until='networkidle')
    ready()
    expect(L('html')).to_have_attribute('lang','en')
    expect(L('h1')).to_have_text('CoreRibbon')
    for lang in ('en','zh'):
        if w<=390:
            L('h1').tap()
        page.mouse.move(1,1)
        page.wait_for_timeout(250)
        page.evaluate('window.scrollTo(0,0)')
        page.screenshot(path=out/f'{lang}-{w}.png',full_page=True)
        if lang=='en':
            if w<=390:
                L('#lang').tap()
            else:
                L('#lang').press('Enter')
            expect(L('html')).to_have_attribute('lang','zh-Hans')
            layout()
    click('help')
    expect(L('#guide')).to_be_visible()
    page.keyboard.press('Escape')
    L('#rows button').first.press('Enter')
    expect(L('#md')).to_have_text('35.034 m')
    L('#scope').select_option('certain')
    expect(L('#empty')).to_be_visible()
    L('#scope').select_option('possible')
    expect(L('#rows tr')).to_have_count(2)
    L('#scope').select_option('current')
    L('#critical').select_option(index=2)
    expect(L('#warning')).to_be_visible()
    expect(L('#rows tr')).to_have_count(2)
    click('zero')
    click('zoom')
    layout()
    click('zoom')
    # Change probe depth and ensure the selected scenario changes the section.
    L('#probe').press('Home')
    expect(L('#probe')).to_have_value('0')
    reading=L('#reading').inner_text()
    L('#probe').press('End')
    expect(L('#probe')).to_have_value('1000')
    expect(L('#reading')).not_to_have_text(reading)
    chart=L('#chart').inner_html()
    L('#shift').press('End')
    expect(L('#shift')).to_have_value('1000')
    view(example,example['uncertainty'])
    assert L('#chart').inner_html()!=chart
    click('lang')
    expect(L('html')).to_have_attribute('lang','en')
    expect(L('#shift')).to_have_value('1000')
    view(example,example['uncertainty'])
    # Exports must describe the input, even while previewing a nonzero offset.
    verify(example)
    L('#shift').press('Home')
    expect(L('#shift')).to_have_value('-1000')
    view(example,-example['uncertainty'])
    L('#zero').tap() if w<=390 else L('#zero').press('Enter')
    ready()
    click('edit')
    for text in ['0,0,0\n0,15,0','0,0,0\n20,180,0','0,0,0\n20,5,=1']:
        L('#survey').fill(text)
        click('apply')
        expect(L('#invalid')).to_be_visible()
        expect(L('#invalid')).not_to_be_empty()
        expect(L('#editor')).to_be_visible()
        layout()
    miss=dict(survey=[[0,0,0],[20,0,0]],dip=0,azimuth=0,
              offset=23,thickness=2,uncertainty=4)
    edit(page,miss)
    view(miss)
    verify(miss)
    L('#shift').press('Home')
    view(miss,-4)
    click('edit')
    job=json.loads((ROOT/'evidence/benchmark.json').read_bytes())['stress']['job']
    edit(page,job)
    expect(L('#rows tr')).to_have_count(500)
    view(job)
    verify(job)
    click('reset')
    ready()
    page.reload(wait_until='networkidle')
    ready()
    assert all(url+f in seen for f in WEB if f not in ('.nojekyll','LICENSE','index.html'))
    assert all(u.startswith(url) for u in seen),seen
    assert not errors,errors
    page.close()
    print("PASS",w,h,"EN ZH, probe, shifted layer, miss, keyboard, CSV, independent geometry, invalid, 501 stations, reload, console",flush=True)


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('output',type=Path)
    ap.add_argument('--live',action='store_true')
    args=ap.parse_args()
    args.output.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
        if args.live:
            url='https://loaff123.github.io/coreribbon/'
        else:
            stage=Path(temp)/'coreribbon'
            stage.mkdir()
            for f in WEB:
                (stage/f).parent.mkdir(exist_ok=True,parents=True)
                shutil.copyfile(ROOT/f,stage/f)
            srv=ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Quiet(*a,directory=temp))
            Thread(target=srv.serve_forever,daemon=True).start()
            url=f'http://127.0.0.1:{srv.server_port}/coreribbon/'
        for f in WEB:
            if f!='.nojekyll':
                with urlopen(url+('' if f=='index.html' else f),timeout=25) as r:
                    assert r.read()==get(f),f
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        if not args.live:
            p=browser.new_page()
            p.route('**/examples/fold.json',lambda route:route.fulfill(status=200,body='broken'))
            p.goto(url)
            expect(p.locator("#error")).to_contain_text("Example unavailable")
            expect(p.locator('#reset')).to_be_disabled()

            p.unroute('**/examples/fold.json')
            p.reload()
            expect(p.locator('#value')).to_have_text('21.590')
            p.close()
            delayed=browser.new_page()
            waiting=[]
            delayed.route('**/examples/fold.json',lambda route:waiting.append(route))
            delayed.goto(url,wait_until='domcontentloaded')
            delayed.locator('#edit').click()
            edit(delayed,dict(survey=[[0,0,0],[30,0,0]],dip=0,azimuth=0,
                              offset=12,thickness=7,uncertainty=1))
            expect(delayed.locator('#value')).to_have_text('7.000')
            waiting[0].continue_()
            expect(delayed.locator('#reset')).to_be_enabled()
            expect(delayed.locator('#value')).to_have_text('7.000')
            delayed.close()
        print(url,browser.version,flush=True)
        for w,h in [(1366,900),(390,844),(320,720),(768,1024)]:
            check(browser,url,w,h,args.output)
        browser.close()
        if not args.live:
            srv.shutdown()
            srv.server_close()


if __name__=='__main__':
    main()
