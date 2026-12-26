import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../daily.js', import.meta.url), 'utf8');
const Daily = vm.runInNewContext(source + '\nDaily');
const fresh = () => ({goals: [], tasks: [], activityXP: 90, future: {preserved: true}});
const fields = {title: 'Прочитать книгу', quest: 'Читать 10 страниц', count: 2, kind: 'mind'};
const today = '2026-12-31', tomorrow = '2027-01-01', later = '2027-01-05';
let seq = 0;
const id = () => String(++seq);

test('create validates before committing, creates a focused goal and makes today playable', () => {
  const db = fresh();
  for (const invalid of [{title:' '}, {quest:'…'}, ...[null, true, '', 0, 366, 1.5, 'abc'].map(count => ({count}))]) {
    assert.throws(() => Daily.create(db, {...fields, ...invalid}, today, id), /[а-я]/i);
    assert.deepEqual(db, fresh());
  }
  const goal = Daily.create(db, {...fields, title:'  Прочитать   книгу ', count:'2'}, today, id);
  assert.equal(db.goals[0], goal);
  assert.equal(goal.title, fields.title);
  assert.equal(goal.createdAt, today);
  assert.equal(goal.daily.kind, fields.kind);
  assert.equal(goal.daily.count, 2);
  assert.equal(goal.progress, 0);
  assert.equal(goal.id, db.focusGoalId);
  assert.equal(Daily.ensure(db, today, id), false);
  assert.equal(db.tasks.length, 1);
  const task = db.tasks[0];
  assert.equal(task.goal, goal.id);
  assert.equal(task.title, fields.quest);
  assert.equal(task.date, today);
  assert.equal(task.source, 'daily');
  const before = JSON.stringify(db);
  assert.throws(() => Daily.create(db, {...fields, title:'ПРОЧИТАТЬ книгу!'}, today, id), /Цель/);
  assert.throws(() => Daily.create(db, {...fields, title:'Читать больше', quest:'читать  10 страниц.'}, today, id), /квест/);
  assert.equal(JSON.stringify(db), before);
});

test('completion is idempotent after reload, extra records and skipped days', () => {
  let db = fresh();
  Daily.create(db, fields, today, id);
  const task = db.tasks[0];
  assert.equal(Daily.complete(db, task.id, tomorrow), false);
  assert.equal(Daily.complete(db, task.id, today), true);
  assert.equal(db.activityXP, 100);
  assert.equal(db.goals[0].progress, 50);
  assert.equal(task.rewardedOn, today);
  db = JSON.parse(JSON.stringify(db));
  const goal = db.goals[0];
  const copy = {...task, id:id(), title:'Другая запись', done:false, rewarded:false, rewardedOn:null};
  db.tasks.push(copy);
  const before = JSON.stringify(db);
  for (const taskId of [task.id, copy.id, 'missing']) assert.equal(Daily.complete(db, taskId, today), false);
  assert.equal(JSON.stringify(db), before);
  assert.equal(Daily.completed(db, goal), 1);
  assert.equal(Daily.ensure(db, later, id), true);
  assert.equal(db.tasks.length, 3);
  assert.equal(Daily.complete(db, db.tasks.at(-1).id, today), false);
  assert.equal(Daily.complete(db, db.tasks.at(-1).id, later), true);
  assert.equal(goal.progress, 100);
  assert.equal(Daily.completed(db, goal), 2);
  assert.deepEqual(structuredClone(goal.progressHistory), [{date:today, progress:50}, {date:later, progress:100}]);
  assert.equal(db.activityXP, 110);
  assert.equal(Daily.dayXP(db, later), 10);
  assert.equal(Daily.ensure(db, '2027-01-06', id), false);
  assert.ok(db.future.preserved);
});

test('daily step for a duplicate still advances the goal without granting another reward', () => {
  const db = fresh();
  const goal = Daily.create(db, {...fields, count:1}, today, id);
  const existing = {id:id(), date:today, title:'Читать 10 страниц!', rewarded:true, done:false};
  db.tasks.push(existing);
  assert.equal(Daily.complete(db, existing.id, today), false);
  assert.equal(Daily.duplicate(db, existing), false);
  const task = db.tasks[0];
  assert.equal(Daily.duplicate(db, task), true);
  assert.equal(Daily.complete(db, task.id, today), true);
  assert.ok(task.xpSuppressed);
  assert.equal(goal.progress, 100);
  assert.equal(db.activityXP, 90);
  assert.equal(Daily.dayXP(db, today), 10);
});

test('a missed day does not create backfill or a second quest when a form spans midnight', () => {
  const db = fresh();
  const goal = Daily.create(db, fields, today, id);
  assert.throws(() => Daily.create(db, {...fields, title:'Ещё одна цель'}, tomorrow, id), /квест/);
  const next = Daily.create(db, {...fields, title:'Пройти 5 км', quest:'Пройти 1 км'}, later, id);
  assert.equal(db.focusGoalId, next.id);
  assert.equal(db.tasks.length, 3);
  assert.equal(Daily.ensure(db, later, id), false);
  assert.equal(Daily.complete(db, db.tasks[0].id, later), false);
  assert.equal(Daily.complete(db, db.tasks[1].id, later), true);
  assert.equal(Daily.completed(db, goal), 1);
  assert.equal(Daily.completed(db, next), 0);
});

test('legacy rewards, bosses, undo, suppression and habits contribute on the day earned', () => {
  const db = fresh();
  db.tasks = [
    {done:true, date:today},
    {rewarded:true, done:false, date:today},
    {rewarded:true, date:today, rewardedOn:tomorrow, boss:true},
    {rewarded:true, date:today, xpSuppressed:true},
    {date:today, done:false}
  ];
  db.habits = [{logs:[today], xpDates:[today,tomorrow]}, {logs:[today]}];
  assert.equal(Daily.dayXP(db, today), 30);
  assert.equal(Daily.dayXP(db, tomorrow), 45);
  assert.equal(Daily.dayXP(db, later), 0);
});

test('a 365-step goal does not display 100% before the last step', () => {
  const db = fresh();
  const goal = Daily.create(db, {...fields, count:365}, '2026-01-01', id);
  for (let day = 1; day <= 365; day++) {
    const date = new Date(Date.UTC(2026, 0, day)).toISOString().slice(0, 10);
    Daily.ensure(db, date, id);
    assert.ok(Daily.complete(db, db.tasks.at(-1).id, date));
    if (day < 365) assert.ok(goal.progress > 0 && goal.progress < 100);
  }
  assert.equal(goal.progress, 100);
  assert.equal(db.activityXP, 90 + 3650);
});

test('the same action cannot pay twice by changing its scheduled day', () => {
  const db = fresh();
  db.tasks = [{id:'old',date:today,rewardedOn:tomorrow,title:'Бегать 15 минут',rewarded:true}];
  const duplicate = {id:'new',date:later,title:'БЕГАТЬ 15 минут!'};
  assert.ok(Daily.duplicate(db,duplicate,tomorrow));
  assert.equal(Daily.duplicate(db,duplicate,later),false);
});
