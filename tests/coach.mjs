import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read=n=>fs.readFileSync(new URL('../'+n,import.meta.url),'utf8');
const {Daily,Coach}=vm.runInNewContext(read('coach.js')+'\n'+read('daily.js')+'\n({Daily,Coach})');
const dates=['2026-03-01','2026-03-02','2026-03-04','2026-03-05','2026-03-06'];
let serial=0;
const id=()=>String(++serial), profile=(title,track)=>({title,track,minutes:10,experience:'new'}), fresh=()=>({goals:[],tasks:[],habits:[],activityXP:0});
test('ready-to-use route for every supported track, four real steps, distinct outcomes, one award per local day',()=>{
  for(const {id:track,label} of Coach.options){
    const db=fresh(),g=Daily.createGuided(db,profile(label,track),dates[0],id);
    const titles=new Set();
    for(let i=0;i<4;i++){
      Daily.ensure(db,dates[i]);const t=db.tasks.at(-1),q=t.guide;titles.add(t.title);
      assert.equal(q.step,i);assert.equal(q.minutes,10);assert.ok(q.steps.length>=2&&q.proof.length>10&&q.tools);
      assert.ok(Daily.complete(db,t.id,dates[i]));assert.ok(!Daily.complete(db,t.id,dates[i]));
    }
    assert.equal(titles.size,4);assert.equal(g.progress,100);assert.equal(db.activityXP,40);
    assert.ok(!Daily.ensure(db,dates[4]));
  }
});
test('the first English exercise is usable without a link; unknown goals require an explicit route, not a random one',()=>{
  assert.equal(Coach.detect('Хочу выучить английский'),'english');
  assert.equal(Coach.detect('Найти удаленную работу'),'job');
  assert.equal(Coach.detect('Научиться плести корзину'),'');
  assert.throws(()=>Daily.createGuided(fresh(),profile('корзина',''),dates[0],id));
  for (const track of ['constructor','__proto__','toString'])assert.throws(()=>Coach.profile(track,5,'new'));
  const d=fresh();Daily.createGuided(d,profile('Мой английский','english'),dates[0],id);
  assert.match(d.tasks[0].guide.steps.join(' '),/Hi, I’m/);
  const c=fresh();Daily.createGuided(c,profile('научиться плести корзину','skill'),dates[0],id);
  assert.ok(c.tasks[0].guide.steps.some(s=>s.includes('плести корзину')));
});
test('simplification changes action not just label; miss and feedback persist across serialized offline reload',()=>{
  let d=fresh();Daily.createGuided(d,profile('Хочу зарабатывать','income'),dates[0],id);
  const first=d.tasks[0];assert.ok(Daily.feedback(d,first.id,dates[0],'hard'));assert.equal(first.guide.steps.length,1);
  assert.equal(first.guide.minutes,5);assert.match(first.guide.steps[0],/ссылку/);
  d=JSON.parse(JSON.stringify(d));Daily.ensure(d,dates[1]);const missed=d.tasks.at(-1);
  assert.ok(missed.guide.easy);assert.equal(missed.guide.step,0);assert.equal(d.activityXP,0);
  assert.ok(Daily.feedback(d,missed.id,dates[1],'normal'));assert.equal(missed.guide.easy,false);
  assert.ok(Daily.complete(d,missed.id,dates[1]));assert.ok(Daily.feedback(d,missed.id,dates[1],'hard'));
  const old=JSON.stringify(d.tasks);
  Daily.ensure(d,dates[2]);assert.equal(d.tasks.at(-1).guide.step,1);assert.ok(d.tasks.at(-1).guide.easy);
  assert.equal(JSON.stringify(d.tasks.slice(0,-1)),old);assert.equal(d.activityXP,10);
});
test('distinct goal artifacts can earn XP, identical generic course exercises cannot farm XP',()=>{
  for(const [track,expected] of [['english',10],['project',20],['skill',20]]){
    const d=fresh();
    for(const title of ['Курс первый','Курс второй'])Daily.createGuided(d,profile(title,track),dates[0],id);
    for(const task of d.tasks)assert.ok(Daily.complete(d,task.id,dates[0]));
    assert.equal(d.activityXP,expected);assert.ok(d.goals.every(g=>g.progress===25));
  }
});
test('legacy saved goals are neither rewritten nor assigned generated tasks',()=>{
  const d=fresh();const g=Daily.create(d,{title:'Старая цель',quest:'Мой старый квест',kind:'mind',count:14},dates[0],id);
  Daily.complete(d,d.tasks[0].id,dates[0]);const legacy=JSON.stringify(g),history=JSON.stringify(d.tasks[0]);
  Daily.createGuided(d,profile('новая цель','income'),dates[1],id);
  assert.equal(JSON.stringify(g),legacy);assert.equal(JSON.stringify(d.tasks[0]),history);
  assert.equal(d.tasks[1].title,'Мой старый квест');assert.ok(!d.tasks[1].guide);
});
