"""Real mixed-orientation/overlap fixture and duplicate digit regression.
Usage: python tests/mixed_orientation_test.py /path/to/private-fixtures
"""
import base64, functools, http.server, os, pathlib, threading, sys
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
photo=pathlib.Path(sys.argv[1])
if photo.is_dir():photo=photo/'rotated-overlap.jpeg'
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(ROOT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  opts=dict(headless=True,args=['--no-sandbox','--disable-gpu','--disable-software-rasterizer','--use-gl=disabled','--no-zygote'])
  if os.environ.get('CHROMIUM_EXECUTABLE'):opts['executable_path']=os.environ['CHROMIUM_EXECUTABLE']
  browser=p.chromium.launch(**opts);page=browser.new_page()
  page.goto(f'http://127.0.0.1:{server.server_port}/');page.wait_for_function('window.ready===true',timeout=60000)
  src='data:image/jpeg;base64,'+base64.b64encode(photo.read_bytes()).decode()
  expected=[(0,0,'Jacaranda',8),(1,0,'Jacaranda',3),(2,0,'Maple',2),(3,0,'Maple',8),
            (0,1,'Tulip Poplar',1),(1,1,'Tulip Poplar',5),(2,1,'Maple',4),(3,1,'Cherry Blossom',2)]
  result=page.evaluate('(src)=>run(src)',src)
  actual=[(*c['grid'],c['species'],c['value']) for c in result['cards'] if c.get('grid') is not None]
  assert sorted(actual)==sorted(expected),actual
  unplaced=[(c['species'],c['value']) for c in result['cards'] if c.get('grid') is None]
  assert unplaced==[('Royal Poinciana',7)],unplaced
  assert result['layoutRecovered'] and result['quality']['status']=='retake' and not result['quality']['collisions']
  assert result['quality']['overlaps'] and page.locator('#confirm').is_disabled()
  print('PASS: 9 identities, 8 grid positions; displaced overlapping Royal Poinciana remains unplaced and scoring blocked',flush=True)
  # Browser decoders can differ: inject the duplicate digit reported on iPhone.
  retry=page.evaluate("""async()=>{
   let r=structuredClone(original),i=r.cards.findIndex(c=>c.species==='Tulip Poplar'&&c.value===5),j=r.cards.findIndex(c=>c.species==='Tulip Poplar'&&c.value===1),c=r.cards[i];
   c.value=1;c.uncertain=true;c.votes=[1,1];delete c.recoveryStrength;delete c.recoveryMargin;
   r.quality.duplicates=[[i,j]];r.quality.reasons.push('Duplicate species and value detected.');
   await recheckNumbers(r,photoImage,$('photo'));return {card:c,duplicates:r.quality.duplicates,quality:r.quality.status};
  }""")
  assert retry['card']['value']==5 and retry['card']['sourceNumberRefined'] and not retry['duplicates'] and retry['quality']=='retake',retry
  print('PASS: duplicate Tulip Poplar 1 corrected to 5; retake safeguard preserved',flush=True)
  # Place the displaced card in a user-selected adjacent cell.
  page.get_by_role('button',name='Place Royal Poinciana 7',exact=True).click()
  assert 'Royal Poinciana 7' in page.locator('#boardHint').inner_text()
  assert page.locator('#confirm').is_disabled()
  page.locator('#add').click() # Cancel placement, without changing the board.
  assert page.get_by_role('button',name='Place Royal Poinciana 7',exact=True).is_visible()
  page.get_by_role('button',name='Edit or remove Royal Poinciana 7').click()
  page.locator('#remove').click()
  assert page.locator('#stats').inner_text().startswith('8 cards')
  page.locator('#undo').click()
  assert page.get_by_role('button',name='Place Royal Poinciana 7',exact=True).is_visible()
  page.get_by_role('button',name='Place Royal Poinciana 7',exact=True).click()
  page.locator('#grid [data-grid="3,2"]').click()
  assert page.locator('#editor').is_hidden() and page.locator('#confirm').is_enabled()
  page.locator('#undo').click();assert page.locator('#confirm').is_disabled()
  print('PASS: direct placement, cancel, remove and undo; scoring safeguard preserved',flush=True)
  browser.close()
finally:server.shutdown()
