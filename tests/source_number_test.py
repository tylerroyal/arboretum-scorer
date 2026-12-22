"""Regression for a misread, slightly misaligned card on the private distant-board photo."""
import base64, functools, http.server, os, pathlib, threading, sys
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[1]
photo=pathlib.Path(sys.argv[1])
if photo.is_dir():photo=photo/'five-card-distant.jpeg'
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  opts=dict(headless=True,args=['--no-sandbox','--disable-gpu','--disable-software-rasterizer','--use-gl=disabled','--no-zygote'])
  if os.environ.get('CHROMIUM_EXECUTABLE'):opts['executable_path']=os.environ['CHROMIUM_EXECUTABLE']
  browser=p.chromium.launch(**opts);page=browser.new_page()
  page.goto(f'http://127.0.0.1:{server.server_port}/');page.wait_for_function('window.ready===true',timeout=60000)
  src='data:image/jpeg;base64,'+base64.b64encode(photo.read_bytes()).decode()
  expected=[(0,0,'Maple',5),(1,0,'Cherry Blossom',6),(2,0,'Cherry Blossom',2),(0,1,'Willow',6),(1,1,'Royal Poinciana',7)]
  result=page.evaluate('([src,limit])=>run(src,limit)',[src,1400])
  actual=[(*c['grid'],c['species'],c['value']) for c in result['cards']]
  assert sorted(actual)==sorted(expected), actual
  print('PASS: distant photo at 1400px',[(c['species'],c['value'],c.get('sourceNumberRefined')) for c in result['cards']],flush=True)
  # Reproduce the iPhone's wrong guess with a slightly undersized board polygon.
  # Detection itself varies across image decoders; inject its observed result.
  retry=page.evaluate("""async()=>{
    let r=structuredClone(original),c=r.cards.find(c=>c.species==='Maple');
    c.value=1;c.uncertain=true;c.votes=[1,1];delete c.recoveryStrength;delete c.recoveryMargin;
    const center=c.poly.reduce((a,b)=>[a[0]+b[0]/4,a[1]+b[1]/4],[0,0]);
    c.poly=c.poly.map(([x,y])=>[center[0]+(x-center[0])*.90,center[1]+(y-center[1])*.90]);
    await recheckNumbers(r,photoImage,$('photo'));return c;
  }""")
  assert retry['value']==5 and retry.get('sourceNumberRefined') and retry['uncertain'],retry
  print('PASS: original-photo retry changes simulated Maple 1 to Maple 5, retains warning',retry['votes'],flush=True)
  browser.close()
finally:server.shutdown()
