// Existing multi-stage goals keep their own milestones and scheduled tasks.
// Mutate only in response to a user action. The caller saves the whole snapshot once.
function ensureGoalTask(goal, date) {
  const step = goal.milestones?.find(m => !m.done);
  if (!step || db.tasks.some(t => t.goal === goal.id && t.milestoneId === step.id && !t.replaced)) return;
  db.tasks.push({
    id: id(), title: step.title, date, time: '', priority: 'Высокий', done: false, rewarded: false,
    goal: goal.id, milestoneId: step.id, source: 'goal-roadmap', difficulty: 'Средняя',
    duration: (step.minutes || 30) + ' минут', proof: step.proof || ''
  });
}

function setGoalStep(task, done) {
  const goal = db.goals.find(g => g.id === task.goal);
  const step = goal?.milestones.find(m => m.id === task.milestoneId);
  if (!step || goal.daily) return;
  step.done = done || db.tasks.some(t => t.goal === goal.id && t.milestoneId === step.id && t.done && !t.replaced);
  goal.progress = Math.round(goal.milestones.filter(m => m.done).length * 100 / goal.milestones.length);
  const history = goal.progressHistory || [];
  goal.progressHistory = history.filter(h => h.date !== today()).concat({date:today(), progress:goal.progress});
  if (done) {
    const next = new Date();
    next.setDate(next.getDate() + 1);
    ensureGoalTask(goal, localDateKey(next));
  }
}

function toggleMilestone(goalId, stepId) {
  return withLatest(() => {
    const goal = db.goals.find(g => g.id === goalId);
    const step = goal?.milestones.find(m => m.id === stepId);
    if (!step || goal.daily) return;
    if (!step.done && goal.milestones.find(m => !m.done) !== step)
      return toast('Сначала заверши предыдущий этап.');
    if (!step.done) ensureGoalTask(goal, today());
    const task = db.tasks.find(t => t.goal === goalId && t.milestoneId === stepId && !t.replaced);
    if (task) return completeTask(task.id);
    setGoalStep({goal:goalId, milestoneId:stepId}, false);
    save();
  });
}
