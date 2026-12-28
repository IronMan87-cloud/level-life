// The caller owns persistence and supplies the local calendar date (YYYY-MM-DD).
const Daily = (() => {
  'use strict';
  const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
  const key = value => clean(value).normalize('NFC').toLocaleLowerCase('ru-RU')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const validCount = count => Number.isInteger(count) && count >= 1 && count <= 365;
  const isDaily = (task, goal) => task.source === 'daily' && task.goal === goal.id;
  const credited = task => task.rewarded || task.done;

  function duplicate(db, task, earnedOn = task.date) {
    const name = key(task.title);
    return db.tasks.some(other => other.id !== task.id && credited(other) &&
      (other.date === task.date || (other.rewardedOn || other.date) === earnedOn) && (!(task.guide && other.guide) || other.goal === task.goal || (task.guide.signature && task.guide.signature === other.guide.signature)) && key(other.title) === name);
  }

  function completed(db, goal) {
    const days = new Set();
    for (const task of db.tasks) {
      if (isDaily(task, goal) && credited(task) && task.date) days.add(task.date);
    }
    return days.size;
  }

  function active(db, goal, date) {
    const daily = goal.daily;
    return daily && (!goal.createdAt || goal.createdAt <= date) && validCount(daily.count) &&
      clean(daily.quest) && completed(db, goal) < daily.count;
  }

  function ensure(db, date) {
    // The same goal on the same local date needs a stable ID on reload and across tabs.
    let changed = false;
    for (const goal of db.goals) {
      if (!active(db, goal, date) ||
          db.tasks.some(task => isDaily(task, goal) && task.date === date)) continue;
      const coached=goal.daily.coach?.v===1 && typeof Coach!=='undefined' && Coach.hasTrack(goal.daily.coach.track);
      const previous=coached && db.tasks.filter(t=>isDaily(t,goal)&&t.date<date).sort((a,b)=>a.date.localeCompare(b.date)).at(-1);
      const guide=coached ? Coach.card(goal,completed(db,goal),Boolean(previous && (!credited(previous)||previous.feedback==='hard'))) : null;
      db.tasks.push({
        id: goal.id + '-' + date, source: 'daily', goal: goal.id, date, title: guide?.title || goal.daily.quest, ...(guide?{guide}:{}),
        rewarded: false, done: false
      });
      changed = true;
    }
    return changed;
  }

  function create(db, fields, date, id, coaching=null) {
    const title = clean(fields.title), quest = clean(fields.quest), kind = clean(fields.kind);
    const count = typeof fields.count === 'string' ? Number(fields.count) : fields.count;
    const goalName = key(title), taskName = key(quest);
    if (!goalName) throw new Error('Введи название цели.');
    if (!taskName) throw new Error('Опиши ежедневный квест.');
    if (!validCount(count)) throw new Error('Укажи целое число выполнений от 1 до 365.');
    if (db.goals.some(goal => key(goal.title) === goalName)) {
      throw new Error('Цель с таким названием уже есть.');
    }
    if (!coaching && (db.goals.some(goal => key(goal.daily?.quest) === taskName && active(db, goal, date)) ||
        db.tasks.some(task => (task.date === date || task.rewardedOn === date) &&
          (!task.replaced || credited(task)) && key(task.title) === taskName))) {
      throw new Error('Такой квест на сегодня уже есть.');
    }
    const goal = {
      id: id(), title, daily: { quest, count, kind, ...(coaching?{coach:coaching}:{}) }, createdAt: date,
      goalPlanVersion: 3, milestones: [], progress: 0, progressHistory: []
    };
    db.goals.push(goal);
    db.focusGoalId = goal.id;
    ensure(db, date);
    return goal;
  }

  function createGuided(db, fields, date, id) {
    const coach=Coach.profile(fields.track,fields.minutes,fields.experience);
    return create(db,{title:fields.title,kind:fields.kind||'custom',quest:Coach.stages(coach.track)[0],count:4},date,id,coach);
  }
  function feedback(db, taskId, date, value){
    const t=db.tasks.find(x=>x.id===taskId && x.date===date && x.source==='daily' && x.guide && !x.replaced);
    const g=t&&db.goals.find(x=>x.id===t.goal);
    if(!g?.daily?.coach||!['hard','normal'].includes(value))return false;
    t.feedback=value;
    if(!credited(t)){
      const guide=Coach.card(g,t.guide.step,value==='hard');
      t.guide=guide;t.title=guide.title;
    }
    return true;
  }
  function complete(db, taskId, date) {
    const task = db.tasks.find(item => item.id === taskId);
    if (!task || task.source !== 'daily' || task.date !== date || task.replaced || credited(task)) return false;
    const goal = db.goals.find(item => item.id === task.goal);
    const count = goal?.daily?.count;
    if (!validCount(count) || goal.createdAt > date) return false;
    if (db.tasks.some(other => isDaily(other, goal) && other.date === date && credited(other))) return false;
    const steps = completed(db, goal) + 1;
    if (steps > count) return false;

    // Keep 100% reserved for the last step, including long (201–365 day) goals.
    const progress = steps === count ? 100 : Math.min(99, Math.max(1, Math.round(100 * steps / count)));
    const history = Array.isArray(goal.progressHistory)
      ? goal.progressHistory.filter(entry => entry?.date !== date) : [];
    history.push({date, progress});
    const suppressed = duplicate(db, task);
    task.done = task.rewarded = true;
    task.rewardedOn = date;
    if (suppressed) task.xpSuppressed = true;
    else db.activityXP = (Number(db.activityXP) || 0) + 10;
    goal.progress = progress;
    goal.progressHistory = history;
    return true;
  }

  function dayXP(db, date) {
    let xp = 0;
    for (const task of db.tasks) {
      if (credited(task) && !task.xpSuppressed && (task.rewardedOn || task.date) === date) {
        xp += task.boss ? 40 : 10;
      }
    }
    for (const habit of db.habits || []) {
      if (habit.xpDates?.includes(date) || habit.logs?.includes(date)) xp += 5;
    }
    return xp;
  }

  return {create, createGuided, feedback, ensure, completed, complete, duplicate, dayXP};
})();
