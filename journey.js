/* The daily journey shares the app's goals, task ledger, dialogs and XP. */
const Journey = (() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const paths = {
    home:'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
    swords:'M3 3h4l13 13-4 4L3 7zM14 20l6-6m-2 4 3 3M14 7l4-4h3v3l-4 4M4 14l6 6m-7 1 6-6',
    target:'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-4 0v4h4',
    user:'M19 21v-2a5 5 0 0 0-5-5h-4a5 5 0 0 0-5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    sound:'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m3-11q6 7 0 14',
    mute:'M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5',
    settings:'M9.3 3.5 10 2h4l.7 1.5 1.9 1.1 1.7-.1 2.2 3.6-.9 1.5v4.8l.9 1.5-2.2 3.6-1.7-.1-1.9 1.1L14 22h-4l-.7-1.5-1.9-1.1-1.7.1-2.2-3.6.9-1.5V9.6l-.9-1.5 2.2-3.6 1.7.1zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
    level:'M5 11 12 5l7 6M5 18l7-6 7 6',
    pencil:'M4 16 17 3l4 4L8 20l-5 1zm10-10 4 4',
    plus:'M5 12h14M12 5v14', arrow:'M4 12h16m-6-6 6 6-6 6', next:'m9 6 6 6-6 6',
    tick:'m4 12 5 5L20 6',
    calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18',
    clock:'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
    trash:'M3 6h18m-12 0V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7',
  };
  const presets = [
    {kind:'power',label:'Подработка',title:'Заработать первые деньги',quest:'Найди реальный заказ и подготовь предложение.',count:4},
    {kind:'mind',label:'Английский',title:'Заговорить на английском',quest:'От знакомства до короткого диалога.',count:4},
    {kind:'health',label:'Чтение',title:'Прочитать книгу',quest:'Читай короткими отрезками и запоминай главное.',count:4}
  ];
  const icon = key => `<svg class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
  const item = name => `<i class="sprite ${name}" aria-hidden="true"></i>`;
  const kind = goal => presets.find(p=>p.kind===goal.daily?.kind)?.kind || 'custom';
  const word = (n,one,few,many) => n%100>=11 && n%100<=14 ? many : n%10===1 ? one : n%10>=2 && n%10<=4 ? few : many;
  const days = n => word(n,'день','дня','дней');
  const percent = g => Math.min(100, Math.max(0, Number(g.progress)||0));
  const shortDate = date => new Date(date+'T12:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'long'});

  function init(){
    document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon));
    document.addEventListener('click', event=>{
      const button=event.target.closest('button[data-action]');
      if(!button||button.disabled)return;
      const {action,ref}=button.dataset;
      if(action==='preset')newGoal(presets[Number(ref)]);
      if(action==='focus'){
        withLatest(()=>{
          if(!db.goals.some(g=>g.id===ref))return;
          db.focusGoalId=ref;
          if(save())showPage('home');
        });
      }
      if(action==='finish'){
        button.disabled=true;
        Promise.resolve(toggleTask(ref)).finally(()=>{button.disabled=false});
      }
      if(action==='simplify'||action==='normal'){
        withLatest(()=>{if(Daily.feedback(db,ref,today(),action==='simplify'?'hard':'normal'))save({silent:true})});
      }
      if(action==='replace')requestTaskReplacement(ref);
      if(action==='remove')deleteItem('tasks',ref);
    });
  }

  function notice(){
    const node=$('deviceNotice');
    node.hidden=!storageError && navigator.onLine;
    node.textContent=storageError || (!navigator.onLine?'Без сети. Прогресс сохраняется на этом устройстве.':'');
    if(storageError && savedRaw){
      const backup=document.createElement('button');
      backup.className='link';
      backup.textContent='Скачать исходный файл';
      backup.onclick=exportData;
      node.append(backup);
    }
  }

  function rename(){
    modal('Имя персонажа',`<form id="nameForm">
      <label for="nickname">Как тебя называть?</label>
      <input class="field" id="nickname" autocomplete="nickname" maxlength="20" required value="${esc(db.heroName||'Странник')}">
      <button class="btn primary wide">Сохранить</button>
    </form>`);
    $('nickname').select();
    $('nameForm').onsubmit=event=>{
      event.preventDefault();
      const name=val('nickname');
      if(!name)return toast('Введи имя персонажа');
      withLatest(()=>{db.heroName=name;if(save())closeModal()});
    };
  }

  function newGoal(model={}){
    if(storageError)return toast(storageError);
    modal('Твоя цель',`<form id="goalForm" novalidate>
      <p class="sub">Назови результат. LEVEL подберёт первый шаг и покажет, как его выполнить.</p>
      <label for="goalTitle">Чего хочешь достичь?</label>
      <input class="field" id="goalTitle" maxlength="90" required placeholder="Например, заговорить на английском" value="${esc(model.title)}">
      <p class="form-error" id="goalError" role="alert"></p>
      <button class="btn primary wide" type="submit">Подобрать маршрут</button>
    </form>`);
    $('goalForm').onsubmit=e=>{
      e.preventDefault();
      const title=val('goalTitle').trim(),err=$('goalError');
      if(!/[\p{L}\p{N}]/u.test(title)){err.textContent='Введи название цели.';return}
      if(db.goals.some(g=>g.title?.trim().toLocaleLowerCase()===title.toLocaleLowerCase())){err.textContent='Цель с таким названием уже есть.';return}
      guideForm(title,model.kind||'custom');
    };
    if(!model.title)$('goalTitle').focus();
  }
  function guideForm(title,kind){
    const detected=Coach.detect(title);
    modal('Подберём маршрут',`<form id="guideForm">
      <p class="guide-target">${esc(title)}</p>
      <label for="guideTrack">${detected?'Подходит такое направление?':'Какой маршрут ближе к твоей цели?'}</label>
      <select class="field" id="guideTrack" required>
        ${!detected?'<option value="" selected disabled>Выбрать подход</option>':''}
        ${Coach.options.map(o=>`<option value="${o.id}" ${o.id===detected?'selected':''}>${esc(o.label)}</option>`).join('')}
      </select>
      <p class="guide-note">${detected?'Это старт на четыре шага, не обещание достичь всей цели за четыре дня.':'Для этой цели нет точного сценария. Можно выбрать близкий маршрут или «Другой навык» для практики по образцу.'}</p>
      <div class="guide-choices"><label>Сколько есть времени?<select class="field" id="guideTime"><option value="5">5 минут</option><option value="10" selected>10 минут</option><option value="20">20 минут</option></select></label>
      <label>Твой опыт<select class="field" id="guideLevel"><option value="new">Начинаю с нуля</option><option value="practiced">Уже пробовал</option></select></label></div>
      <p class="form-error" id="guideError" role="alert"></p>
      <button class="btn primary wide" type="submit">Получить первый квест</button>
      <button class="btn wide" type="button" id="changeGoal">Изменить цель</button>
    </form>`);
    $('changeGoal').onclick=()=>newGoal({title,kind});
    $('guideForm').onsubmit=e=>{
      e.preventDefault();
      const form=$('guideForm'),submit=form.querySelector('[type=submit]');if(submit.disabled)return;
      const fields={title,kind,track:val('guideTrack'),minutes:val('guideTime'),experience:val('guideLevel')};
      submit.disabled=true;
      withLatest(()=>{
        try{Daily.createGuided(db,fields,today(),id)}
        catch(err){$('guideError').textContent=err.message;submit.disabled=false;return}
        if(save()){closeModal();showPage('home')}else submit.disabled=false;
      });
    };
  }
  function guideDetails(task){
    const q=task?.guide;if(!q||!Array.isArray(q.steps))return '';
    return `<div class="coach-detail"><p class="coach-eyebrow">Шаг ${Number(q.step)+1} из 4 · до ${Number(q.minutes)} мин${q.easy?' · короткая версия':''}</p>
      <ol class="coach-steps">${q.steps.map(s=>`<li>${esc(s)}</li>`).join('')}</ol>
      <p class="coach-done"><b>Готово, когда:</b> ${esc(q.proof)}</p><p class="coach-tools"><b>Понадобится:</b> ${esc(q.tools)}</p></div>`;
  }
  function coachRoute(goal,task){
    if(!goal.daily.coach)return '';
    const stages=Coach.stages(goal.daily.coach.track);
    return `<details class="coach-route"><summary>Маршрут на четыре шага</summary><ol>${stages.map((s,i)=>`<li${task?.guide?.step===i?' class="current"':''}>${esc(s)}</li>`).join('')}</ol><small>Стартовый маршрут работает на устройстве без ИИ и отправки цели в сеть.</small></details>`;
  }

  function templates(){
    return `<div class="origins">${presets.map((p,i)=>`
      <button class="origin ${p.kind}" data-action="preset" data-ref="${i}">
        ${item(p.kind)}
        <span class="category">${p.label}</span>
        <strong>${p.title}</strong>
        <span class="description">${p.quest}</span>
        <span class="card-foot">${icon('calendar')}${p.count} ${days(p.count)}${icon('arrow')}</span>
      </button>`).join('')}</div>`;
  }

  function welcome(){
    return `<div class="title-row welcome">
      <div><h1>Выбери первую цель</h1>
      <p>Скажи, чего хочешь достичь. Получи маршрут и понятный первый шаг на сегодня.</p></div>
      <button class="btn primary" onclick="Journey.newGoal()">${icon('plus')}Создать цель</button>
    </div>${templates()}`;
  }

  function goalStats(goal){
    const steps=Daily.completed(db,goal),count=goal.daily.count;
    return `<div class="goal-stats">
      <div>Выполнено ${steps} из ${count}<strong>${percent(goal)}%</strong></div>
      <div class="progress" style="--steps:${count<=30?count:1}"><span style="width:${Math.min(100,steps/count*100)}%"></span></div>
    </div>`;
  }

  function focusCards(goal,task){
    const done=task?.done,finished=percent(goal)===100;
    const label=finished?(goal.daily.coach?'Стартовый маршрут пройден':'Цель достигнута'):done?'Квест выполнен':'Квест дня';
    const reward=task && !task.xpSuppressed && (done || !Daily.duplicate(db,task));
    return `<div class="focus-grid">
      <article class="focus-quest panel ${done||finished?'cleared':''}">
        <div class="card-header">${icon(done||finished?'tick':'swords')}${label}
          ${reward?`<span class="xp-loot">${item('crystal')}+10 XP</span>`:''}
        </div>
        <div class="focus-body">${item(finished?'cup':kind(goal))}<h2>${esc(task?.title || (finished&&goal.daily.coach?goal.title:goal.daily.quest))}</h2></div>
        ${!done&&!finished?guideDetails(task):''}
        ${finished?`<button class="btn primary wide" onclick="Journey.newGoal()">${icon('plus')}Новая цель</button>`:
          done?`<div class="tomorrow">${icon('clock')}Следующий квест откроется завтра</div>`:
          task?`<button class="btn primary wide" data-action="finish" data-ref="${esc(task.id)}">${icon('tick')}Выполнить квест</button>`:
          '<p class="sub">Первый квест появится в день начала цели.</p>'}
        ${task?.guide&&!finished?(!done?
          `<button class="link guide-action" data-action="${task.guide.easy?'normal':'simplify'}" data-ref="${esc(task.id)}">${task.guide.easy?'Вернуть полную версию':'Сделать проще'}</button>`:
          `<div class="guide-feedback">Завтра: ${task.feedback==='hard'?'короткая версия':'обычный шаг'}. <button class="link" data-action="${task.feedback==='hard'?'normal':'simplify'}" data-ref="${esc(task.id)}">${task.feedback==='hard'?'Оставить обычный шаг':'Было сложно'}</button></div>`):''}
      </article>
      <article class="focus-goal panel">
        <div class="card-header">${icon('target')}Моя цель
          <button onclick="showPage('goals')" class="link">Все цели ${icon('next')}</button>
        </div>
        <h2>${esc(goal.title)}</h2>
        ${goalStats(goal)}
        ${coachRoute(goal,task)}
        <p>${finished?(goal.daily.coach?'Четыре шага позади. Это прогресс по маршруту, а не оценка всей цели.':'Все шаги выполнены.'):done?'Сегодняшний шаг засчитан.':'Выполни квест, чтобы продвинуться на один шаг.'}</p>
      </article>
    </div>`;
  }

  function questRow(t, date){
    const daily=t.source==='daily',missed=daily&&!t.done&&t.date<date;
    const disabled=t.replaced||t.date>date||daily&&(t.done||t.date!==date);
    const goal=db.goals.find(g=>g.id===t.goal);
    const note=t.replaced?'Заменён':missed?'Пропущен':t.xpSuppressed?'Повтор без XP':
      t.rewarded?'XP получен':Daily.duplicate(db,t,date)?'Повтор без XP':'+ '+(t.boss?40:10)+' XP';
    const more=typeof requestTaskReplacement==='function'&&!daily&&!t.replaced&&!t.rewarded&&!t.replacementOf;
    return `<div class="task quest-row">
      <button class="check ${t.done?'done':''}" aria-label="${esc(t.title)}" aria-pressed="${!!t.done}" ${disabled?'disabled':''} data-action="finish" data-ref="${esc(t.id)}">${t.done?icon('tick'):''}</button>
      <div class="tasktext">
        <strong>${esc(t.title)}</strong>
        <div class="quest-meta">${[t.time,goal?.title,t.duration,note].filter(Boolean).map(esc).join(' · ')}</div>
        ${t.guide?`<details class="coach-route"><summary>Как выполнить</summary>${guideDetails(t)}</details>`:''}
        ${t.proof?`<div class="quest-meta">${esc(t.proof)}</div>`:''}
        ${more? `<button class="link" data-action="replace" data-ref="${esc(t.id)}">Заменить квест</button>`:''}
      </div>
      ${!daily&&!t.rewarded?`<button class="icon-btn" data-action="remove" data-ref="${esc(t.id)}" aria-label="Удалить квест">${icon('trash')}</button>`:''}
    </div>`;
  }

  function renderQuests(date){
    if(!db.tasks.length){
      $('allTasks').innerHTML=`<div class="empty-state panel">${item('scroll')}<h2>Пока нет квестов</h2><p>Создай цель, чтобы получать квест каждый день.</p><button class="btn" onclick="Journey.newGoal()">Создать цель</button></div>`;
      return;
    }
    const group=(title,list)=>list.length?`<h2 class="group-label">${title}</h2><div class="panel">${list.map(t=>questRow(t,date)).join('')}</div>`:'';
    const sorted=db.tasks.slice().sort((a,b)=>(a.date||'').localeCompare(b.date||''));
    const dated=list=>{
      const dates=new Map();
      for(const row of list){
        if(!dates.has(row.date))dates.set(row.date,[]);
        dates.get(row.date).push(row);
      }
      return [...dates].map(([d,rows])=>group(d?shortDate(d)+' '+d.slice(0,4):'Без даты',rows)).join('');
    };
    $('allTasks').innerHTML=group('Сегодня',sorted.filter(t=>t.date===date))+
      dated(sorted.filter(t=>t.date>date))+dated(sorted.filter(t=>!t.date||t.date<date).reverse());
  }

  function renderGoals(){
    const goals=db.goals.slice().reverse();
    $('goalCards').innerHTML=goals.length?`<div class="cards">${goals.map(goal=>{
      if(!goal.daily)return goalCardHtml(goal);
      return `<article class="panel goal-summary">
        <div>${item(percent(goal)===100?'cup':kind(goal))}<div><h2>${esc(goal.title)}</h2><p>${goal.daily.coach?'Стартовый маршрут · 4 шага':esc(goal.daily.quest)}</p></div></div>
        ${goalStats(goal)}
        <button class="btn wide" data-action="focus" data-ref="${esc(goal.id)}">${percent(goal)===100?(goal.daily.coach?'Маршрут пройден':'Цель достигнута'):'К квесту дня'} ${icon('arrow')}</button>
      </article>`;
    }).join('')}</div>`:`<p>Пока нет целей. Выбери пример или создай свою.</p>${templates()}`;
  }

  function render(date,level,within){
    notice();
    const oldFill=document.querySelector('#adventure .goal-stats .progress span')?.style.width;
    const previousGoal=$('adventure').dataset.goal;

    $('heroName').textContent=db.heroName||'Странник';
    $('heroLevel').textContent=level;
    $('xpLabel').innerHTML=`<b>${within}</b> / 100 XP`;
    $('heroProgress').style.width=within+'%';
    $('dayXP').textContent=Daily.dayXP(db,date);
    const yesterday=new Date();
    do{yesterday.setDate(yesterday.getDate()-1)}while(db.pauseDates.includes(localDateKey(yesterday)));
    const streak=[date,localDateKey(yesterday)].includes(db.lastActive)?Number(db.streak)||0:0;
    $('statStreak').textContent=streak;
    $('streakText').textContent=days(streak)+' подряд';

    const tasks=db.tasks.filter(t=>t.date===date&&!t.replaced);
    const goals=db.goals.filter(g=>g.daily);
    const current=goals.find(g=>g.id===db.focusGoalId);
    const selected=current && (percent(current)<100 || tasks.some(t=>t.goal===current.id&&t.source==='daily'))?
      current:goals.find(g=>percent(g)<100)||current||goals.at(-1);
    const task=selected&&tasks.find(t=>t.source==='daily'&&t.goal===selected.id);
    const heading=`<div class="title-row daily-title"><h1>Сегодня</h1><span id="today">${icon('calendar')}${new Date().toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long'})}</span></div>`;
    const extras=tasks.filter(t=>t!==task).sort((a,b)=>Number(a.done)-Number(b.done)||Number(b.source==='daily')-Number(a.source==='daily'));
    const others=`<div class="section"><h2>${selected?'Другие квесты':'Квесты на сегодня'}</h2>
      <button class="link" onclick="showPage('quests')">Все квесты ${icon('next')}</button></div>
      <div class="panel">${extras.slice(0,3).map(t=>questRow(t,date)).join('')||'<p class="sub">На сегодня квестов нет.</p>'}</div>`;
    const legacy=db.goals.length||tasks.length;
    $('adventure').innerHTML=(selected?heading+focusCards(selected,task)+(extras.length?others:''):
      legacy?heading+others+`<div class="section"><button class="btn primary" onclick="Journey.newGoal()">${icon('plus')}Создать цель</button>
        <button class="btn" onclick="openModal('task')">Новый квест</button></div>`:welcome())+
        (db.pauseDates.includes(date)?'<p class="sub">Пауза включена. Сегодня серия не увеличивается.</p>':'');
    $('adventure').dataset.goal=selected?.id||'';
    const bar=document.querySelector('#adventure .goal-stats .progress span');
    if(bar&&oldFill&&previousGoal===selected.id&&oldFill!==bar.style.width&&
        !matchMedia('(prefers-reduced-motion: reduce)').matches){
      bar.animate([{width:oldFill},{width:bar.style.width}],{duration:500,easing:'ease-out'});
    }
    if($('page-quests').classList.contains('active'))renderQuests(date);
    if($('page-goals').classList.contains('active'))renderGoals();
  }

  return {init, icon, newGoal, rename, render, notice};
})();
