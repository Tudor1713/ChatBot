'use strict';

/* 记忆、说话方式、参考谁的分寸。 */
window.CB.people = app => {
  const { $, el, add, icon, button, iconButton, toast, line, toggle, tip, group, fold, empty, alertBar, dialog, when, errorText } = window.CB;
  const { rpc, sync, getState, available } = app;
  const bump = () => app.settings.touch();

  // ---- 记忆 -----------------------------------------------------------------
  function memos(items, redraw) {
    const list = el('div');
    for (const item of items) {
      const text = el('span', 'text', item.text); text.contentEditable = 'plaintext-only'; text.spellcheck = false; text.setAttribute('role', 'textbox'); text.setAttribute('aria-label', '记忆');
      text.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); text.blur(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); text.textContent = item.text; text.blur(); } });
      text.addEventListener('blur', async () => {
        const value = text.textContent.trim().slice(0, 120); if (value === item.text) return;
        try { if (value) await rpc('memory_update', { id: item.id, text: value }); else await rpc('memory_delete', { id: item.id }); bump(); await redraw(); } catch (err) { text.textContent = item.text; toast(errorText(err), 'error'); }
      });
      list.append(add(el('div', 'memo'), text, item.source === 'auto' ? el('span', 'tag', '自动') : null, iconButton('删除', 'x', async () => {
        await rpc('memory_delete', { id: item.id }); bump(); await redraw();
        toast('已删除', 'info', { label: '撤销', run: async () => { await rpc('memory_add', { session_id: item.session_id || list.dataset.owner, text: item.text }); bump(); await redraw(); } });
      }, { cls: 'danger' })));
    }
    return list;
  }
  function adder(owner, redraw) {
    const form = el('form', 'memo-add with-end'), input = el('input', 'ctl'); input.maxLength = 120; input.placeholder = '不吃香菜'; input.setAttribute('aria-label', '记一条'); form.dataset.owner = owner;
    const go = iconButton('记下 Enter', 'plus', async () => {
      const text = input.value.trim(); if (!text) { input.focus(); return; }
      await rpc('memory_add', { session_id: owner, text }); bump(); await redraw(); requestAnimationFrame(() => $(`.memo-add[data-owner="${CSS.escape(owner)}"] input`)?.focus());
    }, { disabled: !available() });
    form.addEventListener('submit', e => { e.preventDefault(); go.click(); }); return add(form, input, go);
  }
  function memoryBlock(items, owner, redraw) { const list = memos(items, redraw); list.dataset.owner = owner; return [list, adder(owner, redraw)]; }

  async function openMemory(session) {
    if (!session?.id) return;
    const box = dialog(session.title || '对方', { onClose: () => sync().catch(() => {}) });
    const save = change => rpc('session_profile_save', { session_id: session.id, ...change });
    const draw = async () => {
      const view = await rpc('memory_view', { session_id: session.id }); if (!box.dialog.open) return;
      const profile = view.profile || {}, goal = $('#chat-goal', box.body) || el('input', 'ctl'), about = $('#chat-context', box.body) || el('textarea', 'ctl');
      if (!goal.id) {
        goal.id = 'chat-goal'; goal.maxLength = 200; goal.value = profile.goal || ''; goal.placeholder = '约周六吃饭';
        about.id = 'chat-context'; about.maxLength = 2000; about.rows = 3; about.value = profile.context || ''; about.placeholder = '大学同学，上个月刚换工作';
        for (const [control, key] of [[goal, 'goal'], [about, 'context']]) control.addEventListener('change', () => save({ [key]: control.value.trim() }).then(() => toast('已保存')).catch(err => toast(errorText(err), 'error')));
      }
      const field = (text, control) => { const label = el('label', '', text); label.htmlFor = control.id; return add(el('div', 'fld'), label, control); };
      const all = view.auto_analyze_scope !== 'selected', auto = toggle(all ? view.auto_analyze : profile.auto_analyze, value => save({ auto_analyze: value }), '新消息自动分析', { disabled: all || !available() });
      if (all) auto.title = '在设置里统一开关';
      const top = box.body.scrollTop;
      box.body.replaceChildren(add(el('section', 'group'), field('这次想聊成什么', goal), field('背景', about), line('新消息自动分析', auto)),
        group('记忆', memoryBlock(view.items || [], session.id, draw), { count: (view.items || []).length || null, end: autoMemory(view.auto) }));
      box.body.scrollTop = top;
    };
    await draw();
  }
  function autoMemory(on) {
    return add(el('span', 'line'), add(el('span', 'lead sub'), el('span', '', '自动记')), toggle(on, async value => { await rpc('memory_auto', { enabled: value }); bump(); await sync(); }, '聊天时自动记'));
  }

  // ---- 我的说话方式 -----------------------------------------------------------
  function style() {
    const info = getState().my_style || {}, body = el('div');
    const learn = async () => { await rpc('style_learn'); bump(); await sync(); toast('学好了'); };
    if (info.busy) { body.append(add(el('div', 'ghost-lines'), el('div', 'skeleton'), el('div', 'skeleton'))); return group('我的说话方式', body); }
    if (!info.learned) return group('我的说话方式', add(el('div', 'row-actions'), button('从聊天里学', 'scan', learn, { disabled: !available() })), { hint: '读最近几百条我自己发过的话，总结用词、语气和标点，由设置里的模型来总结。' });
    rpc('style_get').then(data => {
      const area = el('textarea', 'ctl'); area.rows = 8; area.maxLength = 1200; area.value = data.profile || ''; area.setAttribute('aria-label', '我的说话方式');
      area.addEventListener('change', () => rpc('style_save', { profile: area.value }).then(() => toast('已保存')).catch(err => toast(errorText(err), 'error')));
      add(body, line('照着写', toggle(data.enabled, async value => { await rpc('style_save', { enabled: value }); bump(); await sync(); }, '照着我的说话方式写')), area);
      if (data.examples?.length) body.append(add(el('p', 'said'), data.examples.slice(0, 6).join('　')));
    }).catch(err => body.append(alertBar(errorText(err))));
    return group('我的说话方式', body, { count: `${info.sample_count || 0} 条${info.learned_at ? ' · ' + when(info.learned_at, true) : ''}`, end: iconButton('重新学', 'refresh', learn, { disabled: !available() }) });
  }
  function memoryTab() {
    const root = el('div');
    const draw = async () => {
      const view = await rpc('memory_overview'), people = view.people || [];
      root.replaceChildren(group('关于我', memoryBlock(view.self || [], 'self', draw), { end: autoMemory(view.auto) }), style(), ...(people.length ? [group('关于每个人', people.map(person => {
        const b = add(el('button', 'person'), el('span', 'avatar small', (person.title || '·').slice(0, 1)), add(el('span', 'copy'), el('b', '', person.title), el('span', '', person.preview)), el('span', 'num', person.count));
        b.type = 'button'; b.addEventListener('click', () => openMemory({ id: person.session_id, title: person.title }).catch(err => toast(errorText(err), 'error'))); return b;
      }), { count: people.length })] : []));
    };
    draw().catch(err => root.replaceChildren(alertBar(errorText(err)))); return root;
  }

  // ---- 参考谁的分寸 -----------------------------------------------------------
  function casts(catalog, redraw) {
    const chosen = getState().personas?.selected || [], max = getState().personas?.max || catalog.max || 3, root = el('div');
    const groups = catalog.groups?.length ? catalog.groups : [{ id: 'persona', label: '人物' }, { id: 'method', label: '方法' }];
    for (const part of groups) {
      const items = (catalog.catalog || []).filter(item => item.group === part.id); if (!items.length) continue;
      const grid = el('div', 'casts');
      for (const item of items) {
        const on = chosen.includes(item.id), card = add(el('article', 'cast'), add(el('span', 'tick'), icon('check', 12)), add(el('div'), el('h4', '', item.name), el('span', 'role', item.role || '')), el('p', '', item.tagline || ''), item.scenes?.length ? el('span', 'scenes', item.scenes.join(' · ')) : null);
        card.tabIndex = 0; card.setAttribute('role', 'button'); card.setAttribute('aria-pressed', String(on));
        const flip = async () => {
          const ids = chosen.filter(id => id !== item.id); if (!on && ids.length >= max) { toast(`最多选 ${max} 位`); return; }
          await rpc('personas_select', { ids: on ? ids : [...ids, item.id] }); await sync(); await redraw();
        };
        card.addEventListener('click', e => { if (!e.target.closest('details')) flip().catch(err => toast(errorText(err), 'error')); });
        card.addEventListener('keydown', e => { if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); flip().catch(err => toast(errorText(err), 'error')); } });
        if (item.prompt) card.append(fold('提示词', `cast:${item.id}`, [el('p', 'said', item.prompt), item.source?.url ? button('原文', 'out', () => rpc('personas_source', { id: item.id }), { cls: 'btn-sm btn-ghost' }) : null], { cls: 'why' }));
        grid.append(card);
      }
      root.append(group(part.label, grid));
    }
    return root;
  }
  async function openPersonas() {
    const box = dialog('借谁的分寸', { cls: 'wide' });
    const draw = async () => { const catalog = await rpc('personas_catalog'); if (!box.dialog.open) return; const top = box.body.scrollTop; box.body.replaceChildren(casts(catalog, draw)); box.body.scrollTop = top; };
    await draw();
  }
  function personaTab() {
    const root = el('div'), draw = async () => root.replaceChildren(casts(await rpc('personas_catalog'), draw));
    draw().catch(err => root.replaceChildren(alertBar(errorText(err)))); return root;
  }
  return { openMemory, openPersonas, memoryTab, personaTab };
};
