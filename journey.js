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
    {kind:'power', label:'Сила', title:'Стать сильнее', quest:'Тренироваться 15 минут', count:14},
    {kind:'mind', label:'Интеллект', title:'Прочитать книгу', quest:'Прочитать 10 страниц', count:21},
    {kind:'health', label:'Здоровье', title:'Наладить сон', quest:'Лечь спать до 23:00', count:7},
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
    modal('Новая цель',`<form id="goalForm" novalidate>
      <label for="goalTitle">Чего хочешь достичь?</label>
      <input class="field" id="goalTitle" maxlength="90" required placeholder="Например, пробежать 5 км" value="${esc(model.title)}">
      <label for="goalQuest">Ежедневный квест</label>
      <input class="field" id="goalQuest" maxlength="120" required placeholder="Бегать 15 минут" value="${esc(model.quest)}">
      <label for="goalCount">Сколько раз выполнить квест?</label>
      <div class="count-picker">
        ${[7,14,30].map(n=>`<button type="button" class="btn" data-count="${n}">${n}</button>`).join('')}
        <input id="goalCount" class="field" inputmode="numeric" min="1" max="365" type="number" placeholder="Своё" aria-label="Своё число выполнений">
      </div>
      <div class="goal-hint">${item('crystal')}<span>+10 XP за выполнение. Один шаг в день.<br>Пропуск не обнуляет прогресс цели.</span></div>
      <p class="form-error" id="goalError" role="alert"></p>
      <button class="btn primary wide" type="submit">Создать цель ${icon('arrow')}</button>
    </form>`);
    const count=$('goalCount'),form=$('goalForm'),error=$('goalError');
    const options=[...form.querySelectorAll('[data-count]')];
    let choice;
    function selectCount(value){
      choice=value;
      options.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.count===value)));
      count.classList.toggle('custom-count', !choice && !!count.value);
      error.textContent='';
    }
    const initial=String(model.count||7);
    if(!options.some(b=>b.dataset.count===initial))count.value=initial;
    selectCount(count.value?'':initial);
    options.forEach(b=>b.onclick=()=>{count.value='';selectCount(b.dataset.count)});
    form.oninput=event=>{
      error.textContent='';
      if(event.target===count)selectCount('');
    };
    form.onsubmit=event=>{
      event.preventDefault();
      const submit=form.querySelector('[type=submit]');
      if(submit.disabled)return;
      submit.disabled=true;
      const input={title:val('goalTitle'),quest:val('goalQuest'),count:choice||count.value,kind:model.kind||'custom'};
      withLatest(()=>{
        try{Daily.create(db,input,today(),id)}
        catch(e){error.textContent=e.message;submit.disabled=false;return}
        if(save()){
          closeModal();
          showPage('home');
        }else submit.disabled=false;
      });
    };
    if(!model.title)$('goalTitle').focus();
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
      <p>Начни с готовой цели или создай свою. Каждый день тебя ждёт квест.</p></div>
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
    const label=finished?'Цель достигнута':done?'Квест выполнен':'Квест дня';
    const reward=task && !task.xpSuppressed && (done || !Daily.duplicate(db,task));
    return `<div class="focus-grid">
      <article class="focus-quest panel ${done||finished?'cleared':''}">
        <div class="card-header">${icon(done||finished?'tick':'swords')}${label}
          ${reward?`<span class="xp-loot">${item('crystal')}+10 XP</span>`:''}
        </div>
        <div class="focus-body">${item(finished?'cup':kind(goal))}<h2>${esc(goal.daily.quest)}</h2></div>
        ${finished?`<button class="btn primary wide" onclick="Journey.newGoal()">${icon('plus')}Новая цель</button>`:
          done?`<div class="tomorrow">${icon('clock')}Следующий квест откроется завтра</div>`:
          task?`<button class="btn primary wide" data-action="finish" data-ref="${esc(task.id)}">${icon('tick')}Выполнить квест</button>`:
          '<p class="sub">Первый квест появится в день начала цели.</p>'}
      </article>
      <article class="focus-goal panel">
        <div class="card-header">${icon('target')}Моя цель
          <button onclick="showPage('goals')" class="link">Все цели ${icon('next')}</button>
        </div>
        <h2>${esc(goal.title)}</h2>
        ${goalStats(goal)}
        <p>${finished?'Все шаги выполнены.':done?'Сегодняшний шаг засчитан.':'Выполни квест, чтобы продвинуться на один шаг.'}</p>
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
        <div>${item(percent(goal)===100?'cup':kind(goal))}<div><h2>${esc(goal.title)}</h2><p>${esc(goal.daily.quest)}</p></div></div>
        ${goalStats(goal)}
        <button class="btn wide" data-action="focus" data-ref="${esc(goal.id)}">${percent(goal)===100?'Цель достигнута':'К квесту дня'} ${icon('arrow')}</button>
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
