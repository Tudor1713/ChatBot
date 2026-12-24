'use strict';

/* 模型下拉：清单来自 WorkBuddy 网关（model-catalog.js 是随包的一份，刷新时向网关要新的）。
   表单里提交的仍是一个普通文本字段，所以清单里没有的模型也能填。 */
window.CB.models = (() => {
  const { el, add, icon, iconButton } = window.CB;
  const RELAY = 'http://127.0.0.1:8797', CUSTOM = '__custom__';
  const FIELDS = ['model_name', 'reply_model', 'vision_model'], TIERS = [['free', '免费'], ['light', '轻量'], ['main', '标准'], ['premium', '旗舰']];

  const list = name => ((window.WB_MODEL_CATALOG || {}).models || []).filter(m => m && m.id && (name !== 'vision_model' || m.vision));
  function tierOf(m) { const v = Number(m.credits_value); return m.tier || (m.free || v === 0 ? 'free' : v < .3 ? 'light' : v >= .6 ? 'premium' : 'main'); }
  function facts(m) {
    const n = Number(m.context_length || 0), size = !n ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M` : `${Math.round(n / 1000)}k`;
    return [m.credits ? m.credits.replace(/^x/i, '×') : '', size].map(text => el('span', '', text));
  }
  function build(name, value, optional) {
    const s = add(el('select', 'ctl'), add(el('button'), el('selectedcontent'))), models = list(name), known = models.some(m => m.id === value); s.id = name;
    if (optional) s.append(new Option('跟主模型一样', ''));
    for (const [tier, text] of TIERS) {
      const own = models.filter(m => tierOf(m) === tier); if (!own.length) continue;
      const box = el('optgroup'); box.label = text;
      for (const m of own) { const o = new Option('', m.id); add(o, el('span', '', m.name || m.id), add(el('span', 'opt-facts'), m.vision ? icon('image', 12) : null, facts(m))); o.title = m.id; box.append(o); }
      s.append(box);
    }
    if (value && !known) s.append(new Option(value, value));
    s.append(new Option('自己填…', CUSTOM)); s.value = value || (optional ? '' : CUSTOM); return s;
  }
  function field(label, name, value, optional) {
    const wrap = el('div', 'fld'), title = add(el('label', '', label)), hidden = el('input'), custom = el('input', 'ctl mono'), said = el('p', 'said err');
    title.htmlFor = name; hidden.type = 'hidden'; hidden.name = name; hidden.value = String(value || '').trim(); said.hidden = true;
    custom.autocomplete = 'off'; custom.spellcheck = false; custom.placeholder = 'deepseek-v4.1-flash'; custom.setAttribute('aria-label', `${label}名称`);
    let pick = build(name, hidden.value, optional);
    const follow = () => { const own = pick.value === CUSTOM; custom.hidden = !own; if (own) { hidden.value = custom.value.trim(); custom.focus(); } else hidden.value = pick.value; };
    custom.hidden = pick.value !== CUSTOM; custom.addEventListener('input', () => { hidden.value = custom.value.trim(); }); pick.addEventListener('change', follow);
    const again = iconButton('刷新清单', 'refresh', async () => {
      said.hidden = true;
      try {
        const answer = await fetch(`${RELAY}/v1/catalog?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) }), data = answer.ok ? await answer.json() : null;
        if (!data?.models?.length) throw new Error();
        window.WB_MODEL_CATALOG = data; const next = build(name, hidden.value, optional); pick.replaceWith(next); pick = next; pick.addEventListener('change', follow); custom.hidden = pick.value !== CUSTOM;
      } catch { said.textContent = '没连上模型网关（127.0.0.1:8797）'; said.hidden = false; }
    });
    return add(wrap, title, add(el('div', 'with-end'), pick, again), custom, said, hidden);
  }
  return { handles: name => FIELDS.includes(name), field };
})();
