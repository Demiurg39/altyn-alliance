'use strict';
/* =====================================================================
   Общая часть ИИ-помощника: инструменты чтения данных, подготовка
   действий и локальный разбор команд без интернета.
   Работает напрямую с чистым движком E (без vm, eval и __* глобалей).
   ===================================================================== */
(function initAssistant() {
  function findTicket(E, no) {
    const num = Number(no);
    if (!Number.isInteger(num) || num <= 0) return null;
    const t = E.ST.tickets.find(x => x.no === num);
    return t ? { id: t.id, no: t.no, room: t.room } : null;
  }

  /* ---------- инструменты чтения ---------- */
  const READ = {
    overview: {
      d: 'Сводка: занятость, свободные места, заявки, ближайшая пересменка',
      s: {},
      run: E => {
        const s = E.stats();
        const sP = E.stats(r => r.camp === 'П');
        const sL = E.stats(r => r.camp === 'Л');
        const nx = E.nextShiftDate();
        const open = E.ST.tickets.filter(E.tOpen);
        return {
          сегодня: E.ST.today,
          занято: s.busy,
          мест: s.total,
          свободно: s.free,
          загрузка: s.pct + '%',
          гостей: s.guests,
          пионерский: { занято: sP.busy, свободно: sP.free },
          лагерь2700: { занято: sL.busy, свободно: sL.free },
          ремонт: s.rep,
          уборка: s.clean,
          заявки_открыто: open.length,
          срочных: open.filter(t => t.urgent).length,
          без_мастера: open.filter(t => t.st === 'new').length,
          ближайшая_пересменка: nx,
          без_места: E.ST.noBed.length,
        };
      },
    },

    free_beds: {
      d: 'Свободные кровати по корпусу или лагерю',
      s: { korpus: 'string?', camp: 'П|Л?' },
      run: (E, a = {}) => {
        const korpus = a.korpus ? String(a.korpus).trim().toUpperCase() : '';
        const camp = ['П', 'Л'].includes(a.camp) ? a.camp : '';
        const res = {};
        E.beds().forEach(b => {
          const r = E.room(b.room);
          if (!r || E.roomStatus(r.id) === 'rep' || E.ST.occ[b.id]) return;
          if (korpus && r.k !== korpus) return;
          if (camp && r.camp !== camp) return;
          (res[r.k] = res[r.k] || []).push(b.id);
        });
        return Object.fromEntries(
          Object.entries(res).map(([k, v]) => [k, { свободно: v.length, примеры: v.slice(0, 8) }])
        );
      },
    },

    find_person: {
      d: 'Найти человека по ФИО или табельному номеру: где живёт, смена, сменщик',
      s: { q: 'string' },
      run: (E, a = {}) => {
        const q = String(a.q || '')
          .toLowerCase()
          .trim();
        if (q.length < 2) return [];
        return Object.values(E.BASE.emp)
          .concat(Object.values(E.ST.empAdd))
          .filter(
            e =>
              e.tab === q ||
              (q.includes(' ')
                ? e.name.toLowerCase().includes(q)
                : e.name
                    .toLowerCase()
                    .split(' ')
                    .some(w => w.startsWith(q)))
          )
          .slice(0, 6)
          .map(e => {
            const b = E.whereIs(e.tab);
            const m = E.emp(e.mate);
            return {
              таб: e.tab,
              фио: e.name,
              должность: e.pos,
              лагерь: E.CAMPS[e.camp],
              смена: E.SHIFT[e.shift],
              сейчас: b ? b + ', до ' + E.isoToRu(E.ST.occ[b].out) : 'дома',
              сменщик: m ? m.name : '',
            };
          });
      },
    },

    room_info: {
      d: 'Комната: статус, жильцы, заявки, инвентарь',
      s: { room: 'string' },
      run: (E, a = {}) => {
        const rid = String(a.room || '')
          .trim()
          .toUpperCase();
        const r = E.room(rid);
        if (!r) return { ошибка: 'Нет такой комнаты' };
        return {
          комната: r.id,
          лагерь: E.CAMPS[r.camp],
          этаж: r.floor,
          мест: r.places,
          статус: { ok: 'работает', clean: 'нужна уборка', rep: 'на ремонте' }[E.roomStatus(r.id)],
          жильцы: E.bedsOf(r.id).map(b => ({
            кровать: b.id,
            кто: E.ST.occ[b.id]
              ? E.ST.occ[b.id].name + ' до ' + E.isoToRu(E.ST.occ[b.id].out)
              : 'свободна',
          })),
          заявки: E.ST.tickets
            .filter(t => t.room === r.id)
            .slice(0, 5)
            .map(t => '№ ' + t.no + ' ' + E.T_ST[t.st] + ': ' + t.text),
          сломано: E.inventory(r.id)
            .filter(i => i.st !== 'ok')
            .map(i => i.name),
        };
      },
    },

    tickets: {
      d: 'Список заявок с фильтром: статус new/work/done/rej, срочные',
      s: { status: 'string?', urgent: 'boolean?' },
      run: (E, a = {}) => {
        const st = ['new', 'work', 'done', 'rej'].includes(a.status) ? a.status : '';
        return E.ST.tickets
          .filter(t => (!st ? E.tOpen(t) : t.st === st) && (!a.urgent || t.urgent))
          .slice(0, 15)
          .map(t => ({
            номер: t.no,
            комната: t.room,
            категория: t.cat,
            статус: E.T_ST[t.st],
            срочно: t.urgent,
            текст: t.text,
            мастер: t.master ? E.masterBy(t.master)?.name || '' : '',
          }));
      },
    },

    shift_plan: {
      d: 'План пересменки на дату ГГГГ-ММ-ДД (или ближайшую): сколько заедет, своих кроватей, новых, без места',
      s: { date: 'string?' },
      run: (E, a = {}) => {
        const d = a.date && E.isValidIsoDate(String(a.date)) ? String(a.date) : E.nextShiftDate();
        const L = E.allLists()[d];
        if (!L) return { ошибка: 'Нет списка на ' + (d || 'ближайшую дату') };
        if (E.ST.applied[d]) return { дата: d, проведена: E.ST.applied[d] };
        const p = E.buildPlan(L, E.ST);
        const c = t => p.arr.filter(x => x.type === t).length;
        return {
          дата: d,
          заезд: L.arr.length,
          выезд: L.dep.length,
          свои_кровати: c('own'),
          новые: c('new') + c('pair') + c('moved'),
          без_места: p.arr.filter(x => x.type === 'none').map(x => x.r.name + ': ' + x.reason),
        };
      },
    },

    cleaning_list: {
      d: 'Список комнат на уборку на дату ГГГГ-ММ-ДД (или ближайшую пересменку): срочные (окно 1 час), текущие, плановые, комплекты белья',
      s: { date: 'string?', camp: 'П|Л?', korpus: 'string?', scope: 'all|now|scheduled?' },
      run: (E, a = {}) => {
        const sched = E.buildCleaningSchedule({
          date: a.date && E.isValidIsoDate(String(a.date)) ? String(a.date) : undefined,
          camp: ['П', 'Л'].includes(a.camp) ? a.camp : 'all',
          korpus: a.korpus ? String(a.korpus).trim().toUpperCase() : '',
          scope: ['all', 'now', 'scheduled'].includes(a.scope) ? a.scope : 'all',
        });
        return {
          дата: sched.summary.date,
          лагерь: sched.summary.campName,
          корпус: sched.summary.korpus,
          всего_комнат: sched.summary.totalRooms,
          срочных_окно_1_час: sched.summary.urgentRooms,
          сейчас_на_уборке: sched.summary.nowRooms,
          плановых: sched.summary.plannedRooms,
          комплектов_белья: sched.summary.totalLinenSets,
          окно_уборки: sched.summary.windowLabel,
          по_корпусам: sched.summary.byBuilding.map(b => ({
            корпус: b.korpus,
            этаж: b.floor,
            комнат: b.rooms,
            срочных: b.urgent,
            белья: b.linenSets,
          })),
          примеры_комнат: sched.items.slice(0, 12).map(it => ({
            комната: it.room,
            приоритет: it.priorityLabel,
            окно: it.windowLabel,
            белья: it.bedsToClean,
            объём: it.volumeLabel,
          })),
        };
      },
    },

    masters: {
      d: 'Мастера и их загрузка',
      s: {},
      run: E =>
        E.ST.masters.map(m => ({
          id: m.id,
          фио: m.name,
          специальность: m.spec,
          категории: m.cats,
          в_работе: E.ST.tickets.filter(t => t.master === m.id && t.st === 'work').length,
        })),
    },
  };

  /* ---------- действия: только предложения для подтверждения ---------- */
  const WRITE = {
    set_room_status: {
      d: 'Изменить статус комнаты: ok (работает), clean (уборка), rep (ремонт)',
      s: { room: 'string', status: 'ok|clean|rep' },
      make: (a = {}) => {
        const room = String(a.room || '')
          .trim()
          .toUpperCase();
        const st = String(a.status || '').trim();
        if (!room || !['ok', 'clean', 'rep'].includes(st)) return null;
        return {
          action: 'setRoomStatus',
          args: { room, st },
          title: `Комната ${room}: ${{ ok: 'работает', clean: 'нужна уборка', rep: 'на ремонт' }[st]}`,
        };
      },
    },
    set_room_places: {
      d: 'Изменить число мест в комнате (1–12)',
      s: { room: 'string', places: 'number' },
      make: (a = {}) => {
        const room = String(a.room || '')
          .trim()
          .toUpperCase();
        const n = Math.round(Number(a.places));
        if (!room || !(n >= 1 && n <= 12)) return null;
        return {
          action: 'setRoomPlaces',
          args: { room, n },
          title: `Комната ${room}: сделать ${n} мест`,
        };
      },
    },
    assign_master: {
      d: 'Назначить мастера на заявку по номеру',
      s: { ticket_no: 'number', master_id: 'string' },
      make: (a = {}, E) => {
        const t = findTicket(E, a.ticket_no);
        const m = E.masterBy(String(a.master_id || ''));
        if (!t || !m) return null;
        return {
          action: 'ticketUpdate',
          args: {
            id: t.id,
            patch: { master: m.id, st: 'work' },
            note: 'Назначен мастер: ' + m.name,
          },
          title: `Заявка № ${t.no} (${t.room}): назначить ${m.name}`,
        };
      },
    },
    close_ticket: {
      d: 'Закрыть заявку как выполненную',
      s: { ticket_no: 'number' },
      make: (a = {}, E) => {
        const t = findTicket(E, a.ticket_no);
        return (
          t && {
            action: 'ticketUpdate',
            args: { id: t.id, patch: { st: 'done' }, note: 'Выполнено' },
            title: `Заявка № ${t.no} (${t.room}): закрыть как выполненную`,
          }
        );
      },
    },
    reject_ticket: {
      d: 'Отклонить заявку с причиной',
      s: { ticket_no: 'number', reason: 'string' },
      make: (a = {}, E) => {
        const t = findTicket(E, a.ticket_no);
        const reason = String(a.reason || 'без причины')
          .trim()
          .slice(0, 200);
        return (
          t && {
            action: 'ticketUpdate',
            args: { id: t.id, patch: { st: 'rej' }, note: 'Отклонена: ' + reason },
            title: `Заявка № ${t.no}: отклонить. Причина: ${reason}`,
          }
        );
      },
    },
    create_ticket: {
      d: 'Создать заявку по комнате от имени коменданта',
      s: { room: 'string', text: 'string' },
      make: (a = {}) => {
        const room = String(a.room || '')
          .trim()
          .toUpperCase();
        const text = String(a.text || '').trim();
        if (!room || text.length < 3) return null;
        return {
          action: 'createTicketKom',
          args: { room, text },
          title: `Новая заявка ${room}: ${text}`,
        };
      },
    },
    evict: {
      d: 'Выселить человека с кровати',
      s: { bed: 'string' },
      make: (a = {}) => {
        const bed = String(a.bed || '')
          .trim()
          .toUpperCase();
        if (!bed) return null;
        return { action: 'evict', args: { bed }, title: `Выселить с кровати ${bed}` };
      },
    },
    place_person: {
      d: 'Заселить сотрудника (таб. №) на кровать',
      s: { tab: 'string', bed: 'string' },
      make: (a = {}) => {
        const tab = String(a.tab || '').trim();
        const bed = String(a.bed || '')
          .trim()
          .toUpperCase();
        if (!/^\d{1,8}$/.test(tab) || !bed) return null;
        return {
          action: 'placeManual',
          args: { kind: 'E', id: tab, bed },
          title: `Заселить таб. № ${tab} на ${bed}`,
        };
      },
    },
    apply_shift: {
      d: 'Провести пересменку на дату ГГГГ-ММ-ДД',
      s: { date: 'string' },
      make: (a = {}) => {
        const date = String(a.date || '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
        return {
          action: 'applyShift',
          args: { date, overrides: {} },
          title: `Провести пересменку ${date.split('-').reverse().join('.')}`,
        };
      },
    },
  };

  /* ---------- локальный режим ---------- */
  const ROOM = /([ПЛ]\d)\s*-?\s*(\d{3})/i;
  const BED = /([ПЛ]\d)\s*-?\s*(\d{3})\s*-\s*(\d{1,2})/i;
  const fmt = o =>
    typeof o === 'string'
      ? o
      : JSON.stringify(o, null, 1)
          .replace(/[{}"[\],]/g, '')
          .replace(/\n\s*\n/g, '\n')
          .trim();

  function localAnswer(text, E, role) {
    const t = String(text || '')
      .toLowerCase()
      .replace(/ё/g, 'е');
    const canAct = role === 'kom';
    const prop = [];
    const room = (t.match(ROOM) || []).slice(1, 3).join('-').toUpperCase();
    const bedM = t.match(BED);
    const bed = bedM ? `${bedM[1]}-${bedM[2]}-${bedM[3]}`.toUpperCase() : '';
    const no = +(
      (t.match(/(?:№|номер|заявк[аиуе]?)\s*(\d{3,5})/) || t.match(/\b(1\d{3})\b/) || [])[1] || 0
    );
    const date = (() => {
      const m = t.match(/(\d{1,2})\.(\d{2})(?:\.(\d{4}))?/);
      if (m) return `${m[3] || E.ST.today.slice(0, 4)}-${m[2]}-${m[1].padStart(2, '0')}`;
      if (/сегодн/.test(t)) return E.ST.today;
      if (/завтр/.test(t)) return E.addDays(E.ST.today, 1);
      return '';
    })();
    const need = () =>
      canAct ? '' : ' Руководитель может смотреть данные, а изменения вносит комендант.';
    const propose = p => {
      if (p && canAct) prop.push(p);
    };

    if (/помощ|что умеешь|команд/.test(t)) return { reply: HELP, prop };
    if (room && /ремонт/.test(t)) {
      propose(WRITE.set_room_status.make({ room, status: 'rep' }));
      return {
        reply:
          `Готово к подтверждению: комната ${room} уходит на ремонт. Жильцов система не выселяет, новых не заселит.` +
          need(),
        prop,
      };
    }
    if (room && /убор/.test(t)) {
      propose(WRITE.set_room_status.make({ room, status: 'clean' }));
      return { reply: `Отправить ${room} на уборку?` + need(), prop };
    }
    if (room && /(работ|открой|вернуть|верни|готов)/.test(t) && !/заявк/.test(t)) {
      propose(WRITE.set_room_status.make({ room, status: 'ok' }));
      return { reply: `Вернуть ${room} в работу?` + need(), prop };
    }
    const pl = t.match(/(\d{1,2})\s*(?:мест|кроват|человек)/);
    if (room && pl && /(сделай|постав|измени|добав|убер|мест[ао]? в)/.test(t)) {
      propose(WRITE.set_room_places.make({ room, places: +pl[1] }));
      return {
        reply:
          `Изменить вместимость ${room} на ${pl[1]}. Убрать можно только свободные и не закреплённые кровати.` +
          need(),
        prop,
      };
    }
    if (no && /назнач/.test(t)) {
      const ms = E.ST.masters;
      const m = ms.find(
        x =>
          t.includes(x.name.split(' ')[0].toLowerCase()) ||
          t.includes(x.spec.toLowerCase().slice(0, 6))
      );
      const tk = findTicket(E, no);
      if (!tk) return { reply: `Заявка № ${no} не найдена.`, prop };
      if (!m) {
        return {
          reply: `Кого назначить на № ${no}? Мастера: ${ms.map(x => x.name + ' (' + x.spec.toLowerCase() + ')').join(', ')}.`,
          prop,
        };
      }
      propose(WRITE.assign_master.make({ ticket_no: no, master_id: m.id }, E));
      return { reply: `Назначить ${m.name} на заявку № ${no}, ${tk.room}?` + need(), prop };
    }
    if (no && /(закр|выполн)/.test(t)) {
      const p = WRITE.close_ticket.make({ ticket_no: no }, E);
      if (!p) return { reply: `Заявка № ${no} не найдена.`, prop };
      propose(p);
      return { reply: `Закрыть заявку № ${no}?` + need(), prop };
    }
    if (no && /отклон/.test(t)) {
      const reason =
        text
          .split(/отклон\S*/i)[1]
          ?.replace(/^[\s,:-]*(причина|потому что|так как)?[\s:,-]*/i, '')
          .trim() || 'Дубль заявки';
      const p = WRITE.reject_ticket.make({ ticket_no: no, reason }, E);
      if (!p) return { reply: `Заявка № ${no} не найдена.`, prop };
      propose(p);
      return { reply: `Отклонить № ${no} с причиной «${reason}»?` + need(), prop };
    }
    if (room && /(создай|оформи|новая заявка|заведи)/.test(t)) {
      const body = text
        .replace(/.*?(создай|оформи|новая заявка|заведи)\S*\s*(заявку)?/i, '')
        .replace(ROOM, '')
        .replace(/^[\s,:—-]+/, '')
        .trim();
      if (body.length < 3) {
        return {
          reply: `Что случилось в ${room}? Напишите, например: «создай заявку ${room} течёт кран».`,
          prop,
        };
      }
      const c = E.classify(body);
      propose(WRITE.create_ticket.make({ room, text: body }));
      return {
        reply:
          `Заявка по ${room}: «${body}». Категория ${c.cat.toLowerCase()}${c.urgent ? ', срочно' : ''}.` +
          need(),
        prop,
      };
    }
    if (bed && /высел/.test(t)) {
      propose(WRITE.evict.make({ bed }));
      return { reply: `Выселить с ${bed}? Комната уйдёт на уборку.` + need(), prop };
    }
    const tab = (t.match(/\b(\d{4,6})\b/) || [])[1];
    if (bed && tab && /(засел|посел|размест)/.test(t)) {
      propose(WRITE.place_person.make({ tab, bed }));
      return {
        reply: `Заселить таб. № ${tab} на ${bed}? Сервер проверит правила перед записью.` + need(),
        prop,
      };
    }
    if (/уборк|убрать|бель[её]|уборщиц/.test(t)) {
      const k = (t.match(/\b([пл]\d)\b/) || [])[1];
      const camp = /2700|рудник/.test(t) ? 'Л' : /пионер/.test(t) ? 'П' : undefined;
      const scope = /сейчас|текущ/.test(t) ? 'now' : 'all';
      const r = READ.cleaning_list.run(E, { date: date || undefined, camp, korpus: k, scope });
      if (!r.всего_комнат) {
        return {
          reply: `На ${E.isoToRu(r.дата)} (${r.корпус !== 'Все корпуса' ? 'корпус ' + r.корпус : r.лагерь}) комнат на уборку нет.`,
          prop,
        };
      }
      const sample = r.примеры_комнат
        .slice(0, 6)
        .map(x => `${x.комната} (${x.приоритет}, ${x.окно}, белья: ${x.белья})`)
        .join('\n');
      return {
        reply: `Уборка на ${E.isoToRu(r.дата)} (${r.корпус !== 'Все корпуса' ? 'корпус ' + r.корпус : r.лагерь}): всего комнат ${r.всего_комнат}, срочных (окно 1 час) ${r.срочных_окно_1_час}, сейчас на уборке ${r.сейчас_на_уборке}, комплектов белья ${r.комплектов_белья}. Окно: ${r.окно_уборки}.\n${sample}`,
        prop,
      };
    }
    if (/пересменк/.test(t)) {
      const r = READ.shift_plan.run(E, { date });
      if (r.ошибка) return { reply: r.ошибка, prop };
      if (r.проведена) {
        return {
          reply: `Пересменка ${r.дата} уже проведена: выехали ${r.проведена.dep}, заселены ${r.проведена.arr}, без места ${r.проведена.none}.`,
          prop,
        };
      }
      if (/(проведи|провести|подтверд)/.test(t)) propose(WRITE.apply_shift.make({ date: r.дата }));
      return {
        reply:
          `Пересменка ${r.дата.split('-').reverse().join('.')}: заезд ${r.заезд}, выезд ${r.выезд}, на свои кровати ${r.свои_кровати}, новым подобрано ${r.новые}, без места ${r.без_места.length}.${r.без_места.length ? '\n' + r.без_места.join('\n') : ''}` +
          (prop.length ? '' : /(проведи|провести)/.test(t) ? need() : ''),
        prop,
      };
    }
    if (/(свобод|сколько мест|есть места)/.test(t)) {
      const k = (t.match(/\b([пл]\d)\b/) || [])[1];
      const camp = /2700|рудник/.test(t) ? 'Л' : /пионер/.test(t) ? 'П' : undefined;
      const r = READ.free_beds.run(E, { korpus: k, camp });
      const lines = Object.entries(r).map(
        ([kk, v]) => `${kk}: ${v.свободно} (например ${v.примеры.slice(0, 4).join(', ')})`
      );
      return {
        reply: lines.length
          ? 'Свободные кровати без учёта ремонта:\n' + lines.join('\n')
          : 'Свободных кроватей нет.',
        prop,
      };
    }
    if (/(срочн|заявк)/.test(t)) {
      const r = READ.tickets.run(E, {
        urgent: /срочн/.test(t),
        status: /выполн|закрыт/.test(t) ? 'done' : /нов/.test(t) ? 'new' : undefined,
      });
      return {
        reply: r.length
          ? r
              .map(
                x =>
                  `№ ${x.номер} · ${x.комната} · ${x.категория}${x.срочно ? ' · срочно' : ''} · ${x.статус}${x.мастер ? ' · ' + x.мастер : ''}\n${x.текст}`
              )
              .join('\n\n')
          : 'Таких заявок нет.',
        prop,
      };
    }
    if (room) {
      return { reply: fmt(READ.room_info.run(E, { room })), prop };
    }
    if (/(где живет|кто живет|найди|найти|где сейчас|сменщик)/.test(t) || tab) {
      const q =
        tab ||
        text
          .replace(/.*?(где живет|где живёт|кто живет|найди|найти|где сейчас|сменщик)\S*/i, '')
          .replace(/[?.!,]/g, '')
          .trim();
      const r = READ.find_person.run(E, { q });
      return {
        reply: r.length
          ? r
              .map(
                p =>
                  `${p.фио}, таб. № ${p.таб} · ${p.должность} · ${p.смена.toLowerCase()} смена · ${p.сейчас}${p.сменщик ? ' · сменщик ' + p.сменщик : ''}`
              )
              .join('\n')
          : 'Никого не нашёл. Напишите фамилию или табельный номер.',
        prop,
      };
    }
    if (/(мастер|загрузк)/.test(t)) {
      const r = READ.masters.run(E);
      return {
        reply: r
          .map(m => `${m.фио}, ${m.специальность.toLowerCase()}: в работе ${m.в_работе}`)
          .join('\n'),
        prop,
      };
    }
    if (/(сводк|итог|что сегодня|как дела|обзор|ситуац)/.test(t)) {
      const o = READ.overview.run(E);
      return {
        reply: `На ${o.сегодня.split('-').reverse().join('.')}: занято ${o.занято} из ${o.мест} (${o.загрузка}), свободно ${o.свободно}. Пионерский: свободно ${o.пионерский.свободно}, Лагерь 2700: ${o.лагерь2700.свободно}. Открыто заявок ${o.заявки_открыто}, срочных ${o.срочных}, без мастера ${o.без_мастера}. На ремонте ${o.ремонт}, ждут уборки ${o.уборка}. Ближайшая пересменка ${o.ближайшая_пересменка ? o.ближайшая_пересменка.split('-').reverse().join('.') : 'не запланирована'}.`,
        prop,
      };
    }
    return { reply: 'Не понял задачу. ' + HELP, prop };
  }

  const HELP = `Примеры:
· сводка на сегодня
· какие комнаты на уборке 12.12
· сколько комнат на уборку в П2
· свободные места в П2
· где живёт Сатыбалдиев
· покажи срочные заявки
· назначь сантехника на заявку 1037
· закрой заявку 1040 / отклони 1041 дубль
· поставь П2-214 на ремонт / верни в работу
· сделай в П3-105 3 места
· создай заявку П1-105 батарея холодная
· пересменка 12.12 / проведи пересменку 12.12`;

  const API = { READ, WRITE, localAnswer, HELP };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else window.ASSISTANT = API;
})();
