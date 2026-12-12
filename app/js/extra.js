'use strict';
/* =====================================================================
   Документы сотрудников, аудит, учётные записи, ИИ-помощник.
   Асинхронные загрузки запускаются в AFTER_RENDER (без side-effects в render).
   ===================================================================== */
const DOC_KINDS = {
  passport: 'Паспорт',
  insurance: 'Медицинская страховка (ДМС)',
  contract: 'Трудовой договор',
  medical: 'Медосмотр',
  safety: 'Инструктаж по охране труда',
  permit: 'Допуск на рудник',
};
const DOCS = {};
const daysTo = d => daysBetween(ST.today, d);

function docState(d) {
  if (!d.expires) return { cls: 'b-done', t: 'Бессрочно', lvl: 0 };
  const n = daysTo(d.expires);
  if (n < 0) return { cls: 'b-urg', t: 'Истёк ' + ddmm(d.expires), lvl: 2 };
  if (n <= 30) return { cls: 'b-y', t: `Истекает через ${pn(n, 'день', 'дня', 'дней')}`, lvl: 1 };
  return { cls: 'b-done', t: 'До ' + isoToRu(d.expires), lvl: 0 };
}

function demoDocs(tab) {
  let x = [...tab].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  const R = () => ((x = (x * 1103515245 + 12345) >>> 0) % 10000) / 10000;
  const hired = addDays('2019-01-01', Math.floor(R() * 2400));
  const pIss = addDays('2017-03-01', Math.floor(R() * 3000));
  const r = R();
  const insIss = addDays(ST.today, -Math.floor(R() * 300));
  const ins =
    r < 0.03
      ? addDays(ST.today, -Math.ceil(R() * 20))
      : r < 0.09
        ? addDays(ST.today, Math.ceil(R() * 25))
        : addDays(insIss, 365);
  const med = addDays(ST.today, -Math.floor(R() * 380));
  const tb = addDays(ST.today, -Math.floor(R() * 188));
  const fixed = R() < 0.2;
  return [
    {
      id: 1,
      kind: 'passport',
      number: 'ID' + (1e6 + Math.floor(R() * 9e6)),
      issuer: 'МКК 211041',
      issued: pIss,
      expires: addDays(pIss, 3652),
      note: '',
    },
    {
      id: 2,
      kind: 'insurance',
      number: 'ДМС-26-' + tab,
      issuer: 'Страховая компания по договору ДМС',
      issued: addDays(ins, -365),
      expires: ins,
      note: 'Медицинская страховка на период вахты',
    },
    {
      id: 3,
      kind: 'contract',
      number: `ТД-${hired.slice(0, 4)}/${tab}`,
      issuer: 'ЗИФ Джеруй, отдел кадров',
      issued: hired,
      expires: fixed ? addDays(ST.today, 30 + Math.floor(R() * 300)) : null,
      note: fixed ? 'Срочный трудовой договор' : 'Бессрочный трудовой договор',
    },
    {
      id: 4,
      kind: 'medical',
      number: 'МО-' + med.slice(0, 4) + '-' + tab,
      issuer: 'Медпункт рудника',
      issued: med,
      expires: addDays(med, 365),
      note: 'Периодический медосмотр, годен',
    },
    {
      id: 5,
      kind: 'safety',
      number: 'ТБ-' + tab,
      issuer: 'Служба охраны труда',
      issued: tb,
      expires: addDays(tb, 182),
      note: 'Повторный инструктаж по охране труда',
    },
  ];
}

async function loadDocs(tab, force) {
  if (DOCS[tab] && !force) return DOCS[tab];
  if (!SERVER) {
    DOCS[tab] = demoDocs(tab);
    render();
    return DOCS[tab];
  }
  DOCS[tab] = 'loading';
  const r = await api('/api/docs' + (SES.role === 'vah' ? '' : '?tab=' + encodeURIComponent(tab)));
  DOCS[tab] = r.ok ? r.docs : { err: r.msg || 'Не удалось загрузить' };
  render();
  return DOCS[tab];
}

function ensureDocsLoaded(tab) {
  if (!DOCS[tab]) loadDocs(tab);
}

function docsBlock(tab, editable) {
  const list = DOCS[tab];
  if (!list || list === 'loading') {
    return '<div><div class="caps muted" style="margin-bottom:6px">Документы</div><div class="small muted">Загрузка…</div></div>';
  }
  if (list.err) {
    return `<div><div class="caps muted">Документы</div><div class="small bad-c">${esc(list.err)}</div></div>`;
  }
  const warn = list.filter(d => docState(d).lvl > 0);
  return `<div class="docs"><div class="row" style="margin-bottom:8px"><span class="caps muted">Документы</span>${warn.length ? `<span class="badge ${warn.some(d => docState(d).lvl === 2) ? 'b-urg' : 'b-y'}">${pn(warn.length, 'требует', 'требуют', 'требуют')} внимания</span>` : '<span class="badge b-done">Всё в порядке</span>'}
    ${editable && SERVER ? `<button class="btn ghost sm right" data-a="docEdit" data-t="${esc(tab)}">+ Добавить</button>` : ''}</div>
    ${
      list
        .map(d => {
          const s = docState(d);
          return `<div class="doc">
      <span class="ic">${ic(d.kind === 'insurance' || d.kind === 'medical' ? 'shield' : 'file')}</span>
      <div class="grow"><div>${DOC_KINDS[d.kind]}${d.number ? ` <span class="muted small">№ ${esc(d.number)}</span>` : ''}</div>
        <div class="xs muted">${esc(d.issuer || '')}${d.issued ? ' · выдан ' + isoToRu(d.issued) : ''}${d.note ? ' · ' + esc(d.note) : ''}</div>
        <div class="row g6 wrap" style="margin-top:6px"><span class="badge ${s.cls}">${s.t}</span>${SERVER && d.file_name ? `<a class="xs" href="/api/docs/file/${d.id}" target="_blank" rel="noopener">${ic('file', 's')} ${esc(d.file_name)}</a>` : ''}</div></div>
      ${editable && SERVER ? `<button class="ibtn" title="Изменить" data-a="docEdit" data-t="${esc(tab)}" data-id="${d.id}">${ic('right', 's')}</button>` : ''}</div>`;
        })
        .join('') || '<div class="small muted">Документов нет</div>'
    }
    ${!editable ? `<div class="xs muted" style="margin-top:8px">${warn.length ? 'Обратитесь к коменданту или в отдел кадров, чтобы продлить документы до заезда.' : 'Документы ведёт отдел кадров и комендант. Нашли ошибку — сообщите коменданту.'}</div>` : ''}
  </div>`;
}

A.docEdit = d => {
  const list = Array.isArray(DOCS[d.t]) ? DOCS[d.t] : [];
  const doc = list.find(x => String(x.id) === d.id) || { kind: 'insurance' };
  const e = emp(d.t);
  openModal(
    () => `${modalHead(doc.id ? 'Документ' : 'Новый документ', esc(e ? e.name : '') + ' · таб. № ' + esc(d.t))}
    <form data-f="docSave" class="col"><input type="hidden" name="tab" value="${esc(d.t)}"><input type="hidden" name="id" value="${esc(doc.id || '')}">
      <label class="fld"><span>Вид</span><select class="sel" name="kind">${Object.entries(DOC_KINDS)
        .map(([k, l]) => `<option value="${k}" ${doc.kind === k ? 'selected' : ''}>${l}</option>`)
        .join('')}</select></label>
      <div class="grid g2"><label class="fld"><span>Номер</span><input class="inp" name="number" value="${esc(doc.number || '')}"></label><label class="fld"><span>Кем выдан</span><input class="inp" name="issuer" value="${esc(doc.issuer || '')}"></label></div>
      <div class="grid g2"><label class="fld"><span>Дата выдачи</span><input class="inp" type="date" name="issued" value="${esc(doc.issued || '')}"></label><label class="fld"><span>Действует до</span><input class="inp" type="date" name="expires" value="${esc(doc.expires || '')}"></label></div>
      <label class="fld"><span>Примечание</span><input class="inp" name="note" value="${esc(doc.note || '')}"></label>
      <label class="fld"><span>Скан или фото (PDF, JPEG, PNG до 6 МБ)${doc.file_name ? ' · сейчас: ' + esc(doc.file_name) : ''}</span><input class="inp" type="file" name="file" accept="application/pdf,image/jpeg,image/png"></label>
      <div class="modal-f">${doc.id ? `<button type="button" class="btn danger" data-a="docDel" data-id="${doc.id}" data-t="${esc(d.t)}">Удалить</button>` : ''}<button type="button" class="btn w" data-a="closeModal">Отмена</button><button class="btn p">Сохранить</button></div>
    </form>`
  );
};

F.docSave = async (d, form) => {
  const f = form.querySelector('[name=file]').files[0];
  let file = null;
  if (f) {
    if (f.size > 6e6) return toast('Файл больше 6 МБ', true);
    const b64 = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(',')[1]);
      r.onerror = rej;
      r.readAsDataURL(f);
    });
    file = { name: f.name, mime: f.type, b64 };
  }
  const r = await api('/api/docs', { ...d, id: +d.id || 0, file });
  if (!r.ok) return toast(r.msg, true);
  closeModal();
  toast('Документ сохранён');
  await loadDocs(d.tab, true);
  DOC_ALERTS = null;
  refresh();
};

A.docDel = async d => {
  if (!confirm('Удалить документ? Запись об удалении останется в журнале аудита.')) return;
  const r = await api('/api/docs/delete', { id: +d.id });
  if (!r.ok) return toast(r.msg, true);
  closeModal();
  toast('Документ удалён');
  await loadDocs(d.t, true);
  DOC_ALERTS = null;
  refresh();
};

/* ---------- ПИН-коды для входа жильцов ---------- */
A.issuePin = async d => {
  if (!SERVER) return toast('ПИН-коды выдаёт сервер лагеря', true);
  const who = d.k === 'gst' ? guestBy(d.id)?.name : emp(d.id)?.name;
  if (d.k !== 'gst' && !confirm(`Выдать новый ПИН-код: ${who}? Старый перестанет работать.`))
    return;
  const r = await api('/api/pin', { kind: d.k, id: d.id });
  if (!r.ok) return toast(r.msg, true);
  openModal(
    () => `${modalHead('ПИН-код для входа', esc(r.name))}
    <div class="card yel p24" style="text-align:center"><div class="caps">Логин</div><div class="num" style="font-size:32px">${esc(r.login)}</div><div class="caps" style="margin-top:12px">ПИН-код</div><div class="num" style="font-size:56px;letter-spacing:.12em">${esc(r.pin)}</div></div>
    <div class="small muted">Передайте лично или распечатайте. Код показан один раз и в журнал не записывается. Человек может сменить его в своём профиле.</div>
    <div class="modal-f"><button class="btn p" data-a="closeModal">Готово</button></div>`
  );
};

/* ---------- Документы: сроки (комендант и руководитель) ---------- */
let DOC_ALERTS = null;
const DOCF = { kind: '', where: 'in' };

async function loadAlerts() {
  if (!SERVER) {
    const rows = [];
    Object.values(BASE.emp)
      .filter(e => DOCF.where === 'all' || whereIs(e.tab))
      .forEach(e =>
        demoDocs(e.tab).forEach(d => {
          if (d.expires && daysTo(d.expires) <= 30) {
            rows.push({
              ...d,
              tab: e.tab,
              full_name: e.name,
              days: daysTo(d.expires),
              bed_id: whereIs(e.tab) || null,
            });
          }
        })
      );
    rows.sort((a, b) => !a.bed_id - !b.bed_id || a.days - b.days);
    const sum = Object.keys(DOC_KINDS).map(k => ({
      kind: k,
      expired: rows.filter(r => r.kind === k && r.days < 0).length,
      soon: rows.filter(r => r.kind === k && r.days >= 0).length,
    }));
    DOC_ALERTS = { rows, sum };
    return render();
  }
  DOC_ALERTS = 'loading';
  const r = await api('/api/docs/alerts' + (DOCF.where === 'in' ? '?in=1' : ''));
  DOC_ALERTS = r.ok ? r : { err: r.msg };
  render();
}

function docsPage() {
  if (!DOC_ALERTS || DOC_ALERTS === 'loading') return topbar('Документы', 'Загрузка…');
  if (DOC_ALERTS.err) return topbar('Документы', esc(DOC_ALERTS.err));
  const rows = DOC_ALERTS.rows.filter(r => !DOCF.kind || r.kind === DOCF.kind);
  const sum = Object.keys(DOC_KINDS)
    .map(k => DOC_ALERTS.sum.find(s => s.kind === k) || { kind: k, expired: 0, soon: 0 })
    .filter(s => +s.expired || +s.soon);
  return (
    topbar(
      'Документы',
      'Истёкшие и истекающие в ближайшие 30 дней: страховка, медосмотр, инструктаж, договор',
      `<div class="seg">${[
        ['in', 'Сейчас в лагере'],
        ['all', 'Все сотрудники'],
      ]
        .map(
          ([v, l]) =>
            `<button class="${DOCF.where === v ? 'on' : ''}" data-a="docWhere" data-v="${v}">${l}</button>`
        )
        .join('')}</div>`
    ) +
    `<div class="page"><div class="grid g4">${sum.map(s => `<button class="card kpi" style="min-height:0;text-align:left;${DOCF.kind === s.kind ? 'box-shadow:inset 0 0 0 2px var(--y)' : ''}" data-a="docKind" data-k="${s.kind}"><span class="caps">${DOC_KINDS[s.kind]}</span><div class="big" style="font-size:34px">${s.expired}<small> истекло</small></div><div class="xs muted">ещё ${s.soon} истекают в течение 30 дней</div></button>`).join('') || '<div class="card empty">Все документы действуют</div>'}</div>
  <div class="card"><div class="card-h"><h3>${pn(rows.length, 'документ', 'документа', 'документов')}${DOCF.kind ? ' · ' + DOC_KINDS[DOCF.kind] : ''}</h3>${DOCF.kind ? '<button class="btn ghost sm right" data-a="docKind" data-k="">Все виды</button>' : ''}</div>
  <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Сотрудник</th><th>Документ</th><th>Срок</th><th>Где сейчас</th></tr></thead><tbody>
  ${
    rows
      .slice(0, 200)
      .map(r => {
        const s = docState(r);
        return `<tr class="${SES.role === 'kom' ? 'click' : ''}" ${SES.role === 'kom' ? `data-a="openPerson" data-t="${esc(r.tab)}"` : ''}><td data-l="Сотрудник">${esc(r.full_name)}<div class="xs muted">таб. № ${esc(r.tab)}</div></td><td data-l="Документ">${DOC_KINDS[r.kind]}<div class="xs muted">${esc(r.number || '')}</div></td><td data-l="Срок"><span class="badge ${s.cls}">${s.t}</span></td><td data-l="Где" class="small">${r.bed_id ? '<b>' + esc(r.bed_id) + '</b>' : '<span class="muted">дома</span>'}</td></tr>`;
      })
      .join('') || '<tr><td colspan="4" class="empty">Нет</td></tr>'
  }
  </tbody></table></div></div></div>`
  );
}

A.docKind = d => {
  DOCF.kind = d.k;
  refresh();
};
A.docWhere = d => {
  DOCF.where = d.v;
  DOC_ALERTS = null;
  refresh();
};
PAGES.kom.nav.splice(
  PAGES.kom.nav.findIndex(n => n.id === 'inventory'),
  0,
  { id: 'docs', label: 'Документы', icon: 'file' }
);
PAGES.kom.pages.docs = docsPage;

/* ---------- Руководитель: аудит и учётные записи ---------- */
PAGES.ruk.nav.push(
  { id: 'docs', label: 'Документы', icon: 'file' },
  {
    id: 'audit',
    label: 'Аудит действий',
    short: 'Аудит',
    icon: 'shield',
    grp: 'Администрирование',
  },
  { id: 'users', label: 'Учётные записи', icon: 'key', grp: 'Администрирование' }
);
PAGES.ruk.pages.docs = docsPage;

const AU = {
  f: { role: '', result: '', source: '', action: '', q: '', from: '', to: '' },
  offset: 0,
  data: null,
};
const ROLE_N = {
  kom: 'Комендант',
  ruk: 'Руководитель',
  vah: 'Вахтовик',
  gst: 'Гость',
  ins: 'Инструктор',
  mas: 'Мастер',
  '': 'Система',
};
const ACT_N = {
  'auth.login': 'Вход',
  'auth.demo': 'Демо-вход',
  'auth.logout': 'Выход',
  'auth.password': 'Смена пароля',
  'system.start': 'Запуск сервера',
  'system.seed': 'Создание базы',
  'act.applyShift': 'Пересменка',
  'act.placeManual': 'Заселение',
  'act.unassignBed': 'Открепление кровати',
  'act.evict': 'Выселение',
  'act.setRoomStatus': 'Статус комнаты',
  'act.markRoomsCleaned': 'Массовая отметка уборки',
  'act.setRoomPlaces': 'Вместимость комнаты',
  'act.addKorpus': 'Новый корпус',
  'act.setInv': 'Инвентарь',
  'act.ticketUpdate': 'Заявка: изменение',
  'act.createTicketKom': 'Заявка коменданта',
  'act.createTicket': 'Заявка жильца',
  'act.useUpload': 'Загрузка списка вахты',
  'act.cancelBooking': 'Отмена брони',
  'act.addMaster': 'Новый мастер',
  'act.tenantReopen': 'Заявка возвращена',
  'act.register': 'Запись на спорт',
  'act.unregister': 'Отмена записи',
  'act.joinWait': 'Лист ожидания',
  'act.leaveWait': 'Выход из ожидания',
  'act.bookField': 'Бронь площадки',
  'act.unbook': 'Отмена брони',
  'act.markAtt': 'Отметка посещения',
  'act.markAttAll': 'Массовая отметка посещения',
  'act.clearAtt': 'Сброс отметок',
  'act.walkIn': 'Пришёл без записи',
  'act.masterTake': 'Мастер взял заявку',
  'act.masterDone': 'Мастер закрыл заявку',
  'act.masterNote': 'Нужна деталь',
  'cleaning.export': 'Выгрузка Excel уборки',
  'docs.view': 'Просмотр документов',
  'docs.download': 'Скачан файл документа',
  'docs.create': 'Документ добавлен',
  'docs.update': 'Документ изменён',
  'docs.delete': 'Документ удалён',
  'users.pin': 'Выдан ПИН',
  'users.reset': 'Сброс пароля',
  'users.block': 'Блокировка',
  'users.unblock': 'Разблокировка',
  'audit.export': 'Выгрузка аудита',
  'ai.ask': 'Вопрос ИИ-помощнику',
  'http.denied': 'Отказ в доступе',
};

const auQS = () => new URLSearchParams(Object.entries(AU.f).filter(([, v]) => v)).toString();
async function loadAudit() {
  AU.data = 'loading';
  const r = await api(`/api/audit?limit=50&offset=${AU.offset}&${auQS()}`);
  AU.data = r.ok ? r : { err: r.msg };
  render();
}
const detailsText = d =>
  Object.entries(d || {})
    .filter(([k]) => k !== '__src')
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
    .join(' · ');

PAGES.ruk.pages.audit = () => {
  if (!SERVER) {
    return (
      topbar('Аудит действий', 'Доступен в рабочей версии с сервером лагеря') +
      `<div class="page"><div class="card"><div class="small muted" style="margin-bottom:12px">На сервере каждое действие, вход и отказ в доступе записываются в журнал, который нельзя изменить или удалить. Здесь — журнал коменданта из демо-данных.</div>${ST.log
        .slice(0, 50)
        .map(
          l =>
            `<div class="kv"><span style="color:var(--fg)">${esc(l.text)}</span><span class="muted xs">${esc(dt(l.t))} · ${esc(l.who)}</span></div>`
        )
        .join('')}</div></div>`
    );
  }
  if (!AU.data || AU.data === 'loading') return topbar('Аудит действий', 'Загрузка…');
  if (AU.data.err) return topbar('Аудит действий', esc(AU.data.err));
  const { rows, total, stats } = AU.data;
  const f = AU.f;
  const sel = (name, opts) =>
    `<select class="sel" data-ch="auF" data-k="${name}" style="width:auto">${opts.map(([v, l]) => `<option value="${v}" ${f[name] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  return (
    topbar(
      'Аудит действий',
      'Кто, что и когда сделал в системе. Записи нельзя изменить или удалить',
      `<a class="btn w" href="/api/audit.csv?${auQS()}">${ic('upload', 's')}Выгрузить CSV</a>`
    ) +
    `<div class="page"><div class="grid g4">
    <div class="card kpi"><span class="caps">Действий за сутки</span><div class="big">${stats.day}</div><div class="xs muted">${pn(+stats.users, 'пользователь', 'пользователя', 'пользователей')}</div></div>
    <button class="card kpi" style="text-align:left" data-a="auQuick" data-k="result" data-v="denied"><span class="caps">Отказы в доступе</span><div class="big ${+stats.denied ? 'bad-c' : ''}">${stats.denied}</div><div class="xs muted">за сутки, нажмите чтобы показать</div></button>
    <button class="card kpi" style="text-align:left" data-a="auQuick" data-k="action" data-v="auth.login"><span class="caps">Неудачные входы</span><div class="big ${+stats.bad_logins > 4 ? 'bad-c' : ''}">${stats.bad_logins}</div><div class="xs muted">за сутки</div></button>
    <button class="card kpi" style="text-align:left" data-a="auQuick" data-k="source" data-v="ai"><span class="caps">Через ИИ-помощника</span><div class="big">${stats.ai}</div><div class="xs muted">вопросы и подтверждённые действия</div></button>
  </div>
  <div class="card"><div class="row wrap g8" style="margin-bottom:14px">
    ${sel('role', [['', 'Все роли'], ...Object.entries(ROLE_N).filter(([k]) => k)])}
    ${sel('result', [
      ['', 'Любой результат'],
      ['ok', 'Успешно'],
      ['denied', 'Отказано'],
      ['error', 'Ошибка'],
    ])}
    ${sel('source', [
      ['', 'Любой источник'],
      ['ui', 'Интерфейс'],
      ['ai', 'ИИ-помощник'],
      ['system', 'Система'],
    ])}
    ${sel('action', [
      ['', 'Все действия'],
      ['auth.', 'Входы и пароли'],
      ['act.', 'Действия в лагере'],
      ['cleaning.', 'Уборка'],
      ['docs.', 'Документы'],
      ['users.', 'Учётные записи'],
      ['ai.', 'ИИ-помощник'],
    ])}
    <input class="inp" type="date" style="width:auto" value="${esc(f.from)}" data-ch="auF" data-k="from" title="С"><input class="inp" type="date" style="width:auto" value="${esc(f.to)}" data-ch="auF" data-k="to" title="По">
    <form data-f="auQ" class="search" style="width:240px">${ic('search', 's')}<input name="q" placeholder="Логин, комната, таб. №" value="${esc(f.q)}"></form>
    ${Object.values(f).some(Boolean) ? '<button class="btn ghost sm" data-a="auReset">Сбросить</button>' : ''}
    <span class="right small muted">${pn(total, 'запись', 'записи', 'записей')}</span></div>
  <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Время</th><th>Кто</th><th>Действие</th><th>Объект и подробности</th><th>Результат</th></tr></thead><tbody>
  ${
    rows
      .map(
        r => `<tr><td data-l="Время" class="small num">${r.at
          .slice(5, 16)
          .replace('-', '.')
          .split(' ')
          .map((x, i) => (i ? x : x.split('.').reverse().join('.')))
          .join(' ')}</td>
    <td data-l="Кто">${esc(r.display_name || r.login || '—')}<div class="xs muted">${ROLE_N[r.role] || esc(r.role)}${r.ip ? ' · ' + esc(r.ip) : ''}</div></td>
    <td data-l="Действие">${esc(ACT_N[r.action] || r.action)}${r.source === 'ai' ? ' <span class="ai">ИИ</span>' : ''}</td>
    <td data-l="Подробности" class="small">${r.target ? '<b>' + esc(r.target) + '</b> ' : ''}<span class="muted">${esc(detailsText(r.details).slice(0, 220))}</span></td>
    <td data-l="Результат">${r.result === 'ok' ? '<span class="badge b-done">Успешно</span>' : r.result === 'denied' ? '<span class="badge b-urg">Отказано</span>' : '<span class="badge b-y">Ошибка</span>'}</td></tr>`
      )
      .join('') || '<tr><td colspan="5" class="empty">Записей нет</td></tr>'
  }
  </tbody></table></div>
  <div class="row" style="margin-top:12px"><button class="btn w sm" data-a="auPage" data-d="-1" ${AU.offset ? '' : 'disabled'}>${ic('left', 's')}Новее</button><span class="small muted">${AU.offset + 1}–${AU.offset + rows.length}</span><button class="btn w sm" data-a="auPage" data-d="1" ${AU.offset + rows.length < total ? '' : 'disabled'}>Старее${ic('right', 's')}</button></div></div></div>`
  );
};

CH.auF = (v, el) => {
  AU.f[el.dataset.k] = v;
  AU.offset = 0;
  loadAudit();
};
F.auQ = d => {
  AU.f.q = d.q.trim();
  AU.offset = 0;
  loadAudit();
};
A.auQuick = d => {
  AU.f[d.k] = AU.f[d.k] === d.v ? '' : d.v;
  AU.offset = 0;
  loadAudit();
};
A.auReset = () => {
  Object.keys(AU.f).forEach(k => (AU.f[k] = ''));
  AU.offset = 0;
  loadAudit();
};
A.auPage = d => {
  AU.offset = Math.max(0, AU.offset + 50 * +d.d);
  loadAudit();
};

let USERS = null;
const UF = { role: '' };
async function loadUsers() {
  USERS = 'loading';
  const r = await api('/api/users');
  USERS = r.ok ? r.users : { err: r.msg };
  render();
}

PAGES.ruk.pages.users = () => {
  if (!SERVER) {
    return (
      topbar('Учётные записи', 'Доступны в рабочей версии с сервером лагеря') +
      '<div class="page"><div class="card small muted">На сервере у каждого сотрудника свой вход: комендант, мастера и инструкторы — по логину и паролю, вахтовики и гости — по табельному номеру или номеру брони и ПИН-коду от коменданта.</div></div>'
    );
  }
  if (!USERS || USERS === 'loading') return topbar('Учётные записи', 'Загрузка…');
  if (USERS.err) return topbar('Учётные записи', esc(USERS.err));
  const list = USERS.filter(u => !UF.role || u.role === UF.role);
  return (
    topbar(
      'Учётные записи',
      `${pn(USERS.length, 'учётная запись', 'учётные записи', 'учётных записей')}. ПИН-коды вахтовикам и гостям выдаёт комендант`,
      `<div class="seg">${[
        ['', 'Все'],
        ['kom', 'Коменданты'],
        ['mas', 'Мастера'],
        ['ins', 'Инструкторы'],
        ['vah', 'Вахтовики'],
        ['gst', 'Гости'],
        ['ruk', 'Руководители'],
      ]
        .map(
          ([v, l]) =>
            `<button class="${UF.role === v ? 'on' : ''}" data-a="uRole" data-v="${v}">${l}</button>`
        )
        .join('')}</div>`
    ) +
    `<div class="page"><div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Имя</th><th>Логин</th><th>Роль</th><th>Последний вход</th><th>Состояние</th><th></th></tr></thead><tbody>
  ${list
    .map(
      u => `<tr><td data-l="Имя">${esc(u.display_name)}</td><td data-l="Логин" class="num small">${esc(u.login)}</td><td data-l="Роль" class="small">${ROLE_N[u.role]}</td>
    <td data-l="Вход" class="small muted">${u.last_login ? u.last_login.slice(8, 10) + '.' + u.last_login.slice(5, 7) + ' ' + u.last_login.slice(11) : 'не входил'}${+u.sessions ? ` · <span class="ok-c">в сети: ${u.sessions}</span>` : ''}</td>
    <td data-l="Состояние">${!u.is_active ? '<span class="badge b-urg">Заблокирован</span>' : u.locked ? '<span class="badge b-y">Пауза после ошибок</span>' : u.must_change ? '<span class="badge b-n">Ждёт смены пароля</span>' : '<span class="badge b-done">Активен</span>'}</td>
    <td class="row g6" style="justify-content:flex-end">${u.id === ME.id ? '<span class="xs muted">это вы</span>' : `<button class="btn w sm" data-a="uReset" data-id="${u.id}" data-n="${esc(u.display_name)}">${u.role === 'vah' || u.role === 'gst' ? 'Новый ПИН' : 'Новый пароль'}</button><button class="btn ${u.is_active ? 'danger' : 'w'} sm" data-a="uActive" data-id="${u.id}" data-v="${u.is_active ? 0 : 1}">${u.is_active ? 'Заблокировать' : 'Разблокировать'}</button>`}</td></tr>`
    )
    .join('')}
  </tbody></table></div></div></div>`
  );
};

A.uRole = d => {
  UF.role = d.v;
  refresh();
};
A.uReset = async d => {
  if (
    !confirm(`Выдать новый пароль: ${d.n}? Старый перестанет работать, все входы будут закрыты.`)
  ) {
    return;
  }
  const r = await api('/api/users/reset', { id: +d.id });
  if (!r.ok) return toast(r.msg, true);
  openModal(
    () =>
      `${modalHead('Новый пароль', esc(d.n))}<div class="card yel p24" style="text-align:center"><div class="caps">Логин</div><div class="num" style="font-size:28px">${esc(r.login)}</div><div class="caps" style="margin-top:12px">Пароль</div><div class="num" style="font-size:36px;letter-spacing:.06em;word-break:break-all">${esc(r.secret)}</div></div><div class="small muted">Показан один раз. При первом входе система попросит сменить пароль на свой.</div><div class="modal-f"><button class="btn p" data-a="closeModal">Готово</button></div>`
  );
  loadUsers();
};
A.uActive = async d => {
  if (d.v === '0' && !confirm('Заблокировать учётную запись? Человек сразу потеряет доступ.'))
    return;
  const r = await api('/api/users/active', { id: +d.id, active: d.v === '1' });
  if (!r.ok) return toast(r.msg, true);
  toast(d.v === '1' ? 'Разблокирован' : 'Заблокирован');
  loadUsers();
};

/* Пост-рендерная загрузка данных без side-effects внутри функций рендера */
AFTER_RENDER.push((role, page) => {
  if ((role === 'kom' || role === 'ruk') && page === 'docs' && !DOC_ALERTS) {
    loadAlerts();
  }
  if (role === 'ruk' && page === 'audit' && SERVER && !AU.data) {
    loadAudit();
  }
  if (role === 'ruk' && page === 'users' && SERVER && !USERS) {
    loadUsers();
  }
  aiPanel();
});

/* ---------- ИИ-помощник сбоку (комендант и руководитель) ---------- */
const AIP = { open: false, msgs: null, busy: false, mode: (window.SRV && SRV.ai) || 'local' };
const aiRoles = ['kom', 'ruk'];

function aiPanel() {
  let el = document.getElementById('aip');
  if (!aiRoles.includes(SES.role) || !PAGES[route().role]) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'aip';
    document.body.appendChild(el);
  }
  if (!AIP.open) {
    el.innerHTML = `<button class="aip-fab" data-a="aiToggle" title="ИИ-помощник">${ic('spark')}<span>Помощник</span></button>`;
    return;
  }
  if (!AIP.msgs) {
    AIP.msgs = [];
    aiHistory();
  }
  const ex =
    SES.role === 'kom'
      ? [
          'Сводка на сегодня',
          'Какие комнаты на уборке 12.12',
          'Свободные места в П2',
          'Покажи срочные заявки',
          'Поставь П2-214 на ремонт',
        ]
      : [
          'Сводка на сегодня',
          'Сколько комнат на уборку 12.12',
          'Свободные места в Лагере 2700',
          'Загрузка мастеров',
        ];
  el.innerHTML = `<aside class="aip">
    <div class="aip-h"><span class="ai">ИИ</span><div class="grow"><b>Помощник</b><div class="xs muted">${AIP.mode === 'claude' ? 'Claude · нужен интернет' : 'Работает на сервере лагеря без интернета'}</div></div>
      <button class="ibtn" data-a="aiClear" title="Очистить">${ic('trash', 's')}</button><button class="ibtn" data-a="aiToggle">${ic('x')}</button></div>
    <div class="aip-b" id="aipb">${AIP.msgs.length ? AIP.msgs.map(aiMsg).join('') : '<div class="small muted">Спросите о данных лагеря или поручите задачу. Изменения помощник только готовит: вы подтверждаете их кнопкой, и они проходят те же проверки, что и ручные, и попадают в аудит.</div>'}
      ${AIP.busy ? '<div class="aip-m a"><span class="dots"><i></i><i></i><i></i></span></div>' : ''}</div>
    <div class="aip-ex">${ex.map(x => `<button class="chip" data-a="aiEx" data-t="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <form data-f="aiAsk" class="aip-f"><input class="inp" name="t" placeholder="Например: какие комнаты на уборке 12.12" autocomplete="off" ${AIP.busy ? 'disabled' : ''}><button class="btn p" ${AIP.busy ? 'disabled' : ''}>${ic('right')}</button></form>
  </aside>`;
  const b = document.getElementById('aipb');
  if (b) b.scrollTop = b.scrollHeight;
}

function aiMsg(m, i) {
  if (m.role === 'user') return `<div class="aip-m u">${esc(m.text)}</div>`;
  return `<div class="aip-m a">${esc(m.text).replace(/\n/g, '<br>')}
    ${(m.prop || [])
      .map(
        (p, j) =>
          `<div class="aip-p ${p.done ? 'done' : ''}"><div class="small">${esc(p.title)}</div>${p.done ? `<div class="xs ${p.done === 'ok' ? 'ok-c' : 'bad-c'}">${esc(p.res || '')}</div>` : `<div class="row g6"><button class="btn p sm" data-a="aiRun" data-i="${i}" data-j="${j}">Выполнить</button><button class="btn w sm" data-a="aiSkip" data-i="${i}" data-j="${j}">Отмена</button></div>`}</div>`
      )
      .join('')}</div>`;
}

async function aiHistory() {
  if (!SERVER) return;
  const r = await api('/api/ai/history');
  if (r.ok) {
    AIP.msgs = r.messages.map(m => ({
      ...m,
      prop: (m.prop || []).map(p => ({
        ...p,
        done: 'old',
        res: 'Предложение из прошлого разговора',
      })),
    }));
    AIP.mode = r.mode;
    aiPanel();
  }
}

async function aiSend(text) {
  text = text.trim();
  if (!text || AIP.busy) return;
  AIP.msgs.push({ role: 'user', text });
  AIP.busy = true;
  aiPanel();
  let r;
  if (SERVER) {
    r = await api('/api/ai', { text });
  } else {
    try {
      const a = ASSISTANT.localAnswer(text, window.CORE, SES.role);
      r = { ok: true, text: a.reply, prop: a.prop };
    } catch (e) {
      r = { ok: false, msg: e.message };
    }
  }
  AIP.busy = false;
  AIP.msgs.push(
    r.ok
      ? { role: 'assistant', text: r.text, prop: r.prop || [] }
      : { role: 'assistant', text: r.msg || 'Помощник недоступен' }
  );
  aiPanel();
  const i = document.querySelector('.aip-f input');
  if (i) i.focus();
}

const LOCAL_RUN = {
  setRoomStatus: a => setRoomStatus(a.room, a.st, WHO),
  setRoomPlaces: a => setRoomPlaces(a.room, a.n, WHO),
  evict: a => evict(a.bed, WHO),
  ticketUpdate: a => ticketUpdate(a.id, a.patch, WHO, a.note),
  placeManual: a => placeManual(a.kind, a.id, a.bed, WHO),
  applyShift: a => applyShift(a.date, a.overrides, WHO),
  createTicketKom: a => {
    const c = classify(a.text);
    return {
      ok: true,
      no: createTicket({
        room: a.room,
        by: 'kom',
        byName: WHO,
        cat: c.cat,
        text: a.text,
        urgent: c.urgent,
      }).no,
    };
  },
};

A.aiToggle = () => {
  AIP.open = !AIP.open;
  document.body.classList.toggle('aip-on', AIP.open);
  aiPanel();
  if (AIP.open) setTimeout(() => document.querySelector('.aip-f input')?.focus(), 0);
};
A.aiEx = d => aiSend(d.t);
F.aiAsk = (d, f) => {
  aiSend(d.t);
  f.reset();
};
A.aiClear = async () => {
  if (SERVER) await api('/api/ai/clear', {});
  AIP.msgs = [];
  aiPanel();
};
A.aiSkip = d => {
  const p = AIP.msgs[+d.i].prop[+d.j];
  p.done = 'skip';
  p.res = 'Отменено';
  aiPanel();
};
A.aiRun = async d => {
  const p = AIP.msgs[+d.i].prop[+d.j];
  if (p.action === 'applyShift' && !confirm(p.title + '?')) return;
  p.done = 'busy';
  aiPanel();
  const r = await act(p.action, { ...p.args, __src: 'ai' }, () => {
    const x = LOCAL_RUN[p.action](p.args);
    return x && typeof x === 'object' ? x : { ok: true };
  });
  p.done = r.ok === false ? 'err' : 'ok';
  p.res = r.ok === false ? r.msg : 'Выполнено' + (r.no ? `, заявка № ${r.no}` : '');
  refresh();
};
