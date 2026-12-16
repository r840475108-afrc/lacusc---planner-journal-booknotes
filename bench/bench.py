"""lacusc interaction benchmark: seeds N entries, times real user actions, CPU-profiles them."""
import sys, json, statistics, collections
from playwright.sync_api import sync_playwright
APP = sys.argv[1] if len(sys.argv) > 1 else __import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)),'..','index.html')
SIZES = [int(x) for x in (sys.argv[2] if len(sys.argv) > 2 else '0,300,1500').split(',')]
THROTTLE = 4

SEED = r"""async (n)=>{
  const day=o=>{const d=new Date();d.setDate(d.getDate()+o);return d.toISOString().slice(0,10)};
  const c=document.createElement('canvas');c.width=360;c.height=90;const x=c.getContext('2d');x.strokeStyle='#3a243a';x.lineWidth=3;x.beginPath();
  for(let i=0;i<60;i++){x.lineTo(10+i*5.6,45+Math.sin(i)*25)}x.stroke();const hw=c.toDataURL('image/png');
  const p=document.createElement('canvas');p.width=900;p.height=700;const y=p.getContext('2d');for(let i=0;i<400;i++){y.fillStyle=`hsl(${i*7%360},70%,70%)`;y.fillRect(Math.random()*900,Math.random()*700,40,40)}const photo=p.toDataURL('image/jpeg',.85);
  const L=['personal','work','school','health','errands'],arr=[];
  for(let i=0;i<n;i++){const k=i%10;
    if(k===9&&i<n*0.2){arr.push({id:'s'+i,kind:'scrap',url:photo,inline:true,title:'pic '+i,created:Date.now()-i});continue}
    arr.push({id:'t'+i,kind:k<6?'task':'event',title:'Entry number '+i+' with a medium length title',date:day((i%120)-60),time:k>=6?String(8+i%12).padStart(2,'0')+':00':'',end:'',list:L[i%5],note:i%4?'':'some note text here',done:i%3===0,checks:{},created:Date.now()-i,hw:i%7===0?hw:undefined})}
  await new Promise((res,rej)=>{const r=indexedDB.open('littleplanner',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');
    r.onsuccess=()=>{const tx=r.result.transaction('kv','readwrite');tx.objectStore('kv').put(arr,'items');tx.oncomplete=()=>{r.result.close();res()};tx.onerror=rej}});
  return JSON.stringify(arr).length}"""

# time from an action until two frames have painted after it
TIMED = r"""async (code)=>{const t0=performance.now();await (new Function('return (async()=>{'+code+'})()'))();
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return performance.now()-t0}"""

ACTIONS = [
 ('switch to Today',  "document.querySelector('#tabs [data-v=today]').click()"),
 ('switch to Week',   "document.querySelector('#tabs [data-v=week]').click()"),
 ('week → next week', "document.querySelector('[data-step=\"7\"]').click()"),
 ('week → back',      "document.querySelector('[data-step=\"-7\"]').click()"),
 ('switch to Month',  "document.querySelector('#tabs [data-v=month]').click()"),
 ('tap a month day',  "document.querySelectorAll('[data-sel]')[12].click()"),
 ('tap another day',  "document.querySelectorAll('[data-sel]')[18].click()"),
 ('add a task',       "const t=document.querySelector('#aTitle');t.value='Bench task '+Math.random();document.querySelector('#addForm').requestSubmit()"),
 ('switch to Lists',  "document.querySelector('#tabs [data-v=lists]').click()"),
 ('tick a task',      "document.querySelector('.tick').click()"),
 ('search typing',    "const q=document.querySelector('#q');q.value='entry 1';q.dispatchEvent(new Event('input',{bubbles:true}))"),
 ('open edit dialog', "document.querySelector('[data-edit]')?.click()"),
 ('close dialog',     "document.querySelector('#ov [data-close],#ov .x,#cancel')?.click()||document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))"),
 ('Journal section',  "document.querySelector('#secs [data-sec=journal]').click()"),
 ('Home section',     "document.querySelector('#secs [data-sec=home]').click()"),
 ('Planner section',  "document.querySelector('#secs [data-sec=planner]').click()"),
]

STROKE = r"""async (sel)=>{const cv=document.querySelector(sel);cv.scrollIntoView({block:'center'});await new Promise(r=>setTimeout(r,100));
  const R=cv.getBoundingClientRect(),ev=(t,x,y)=>cv.dispatchEvent(new PointerEvent(t,{bubbles:true,cancelable:true,pointerType:'pen',pointerId:1,clientX:R.left+x,clientY:R.top+y,pressure:.5}));
  const per=[];ev('pointerdown',20,20);
  for(let i=0;i<120;i++){const t=performance.now();ev('pointermove',20+i*3,20+Math.sin(i/5)*15);per.push(performance.now()-t);if(i%4==3)await new Promise(r=>requestAnimationFrame(r))}
  const t=performance.now();ev('pointerup',380,20);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  per.sort((a,b)=>a-b);return {move_median:per[60],move_p95:per[114],lift_ms:performance.now()-t}}"""

def profile_summary(prof, top=18):
    nodes = {n['id']: n for n in prof['nodes']}
    dt = collections.Counter()
    samples, deltas = prof['samples'], prof['timeDeltas']
    for i, s in enumerate(samples): dt[s] += deltas[i] / 1000
    parent = {}
    for n in prof['nodes']:
        for c in n.get('children', []): parent[c] = n['id']
    self_t = collections.Counter(); total_t = collections.Counter()
    key = lambda n: (n['callFrame']['functionName'] or '(anonymous)') + (f":{n['callFrame']['lineNumber']+1}" if n['callFrame']['url'] else '')
    for nid, ms in dt.items():
        self_t[key(nodes[nid])] += ms; seen = set(); cur = nid
        while cur is not None:
            k = key(nodes[cur])
            if k not in seen: total_t[k] += ms; seen.add(k)
            cur = parent.get(cur)
    return self_t.most_common(top), total_t

with sync_playwright() as p:
    b = p.chromium.launch()
    report = {}
    for n in SIZES:
        ctx = b.new_context(viewport={'width': 1180, 'height': 820}, has_touch=True)
        pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto('file://' + APP); pg.wait_for_timeout(800)
        size = pg.evaluate(SEED, n); pg.evaluate("localStorage.setItem('cutePlanner.pen','1')")
        cdp = ctx.new_cdp_session(pg)
        cdp.send('Emulation.setCPUThrottlingRate', {'rate': THROTTLE})
        t0 = pg.evaluate("performance.now()"); pg.reload(); pg.wait_for_function("document.querySelector('#view')&&document.querySelector('#view').children.length>0", timeout=60000)
        load = pg.evaluate("performance.now()")
        pg.wait_for_timeout(1500)
        pg.click('#secs [data-sec=planner]'); pg.wait_for_timeout(500)
        cdp.send('Profiler.enable'); cdp.send('Profiler.setSamplingInterval', {'interval': 200}); cdp.send('Profiler.start')
        res = {}
        for _ in range(3):
            for name, code in ACTIONS:
                try: ms = pg.evaluate(TIMED, code)
                except Exception as e: ms = None
                res.setdefault(name, []).append(ms)
                pg.wait_for_timeout(120)
        pg.click('#secs [data-sec=planner]'); pg.wait_for_timeout(300)
        strokes = {}
        for sel, how in [('#qCv', None), ('#jInk', 'journal')]:
            if how: pg.click('#secs [data-sec=journal]'); pg.wait_for_timeout(500)
            try: strokes[sel] = pg.evaluate(STROKE, sel)
            except Exception as e: strokes[sel] = str(e)[:80]
        prof = cdp.send('Profiler.stop')['profile']
        top, total = profile_summary(prof)
        report[n] = dict(bytes=size, load_ms=round(load), actions={k: round(statistics.median([x for x in v if x is not None]), 1) if any(x is not None for x in v) else None for k, v in res.items()}, strokes=strokes, errors=errs[:3],
                         hot_self=[(k, round(v)) for k, v in top],
                         hot_total=[(k, round(v)) for k, v in total.most_common(40) if not k.startswith('(') and 'anonymous' not in k][:22])
        ctx.close()
    json.dump(report, open('report.json', 'w'), indent=1)
    for n, r in report.items():
        print(f"\n=== {n} entries  ({r['bytes']/1e6:.1f} MB data)  load {r['load_ms']} ms  [CPU x{THROTTLE}] errors={r['errors']}")
        for k, v in r['actions'].items(): print(f"  {k:<18} {v} ms")
        print('  strokes', r['strokes'])
        print('  hottest (self ms):', r['hot_self'][:12])
        print('  hottest (incl ms):', r['hot_total'][:14])
