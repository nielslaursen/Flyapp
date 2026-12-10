// ---------- Opsætning: tilpas til din base ----------
const BASE_ID = 'appyI3YGINWZceAzr';   // Base-ID fra Airtables API-dokumentation
const T = {
  patterns:  { table: 'Flue Mønstre',    img: 'Photo' },
  materials: { table: 'Binde Materialer', img: 'Image' },
  hooks:     { table: 'Kroge',           img: 'Image' },
};
const KEYS = Object.keys(T);

// Valgknapper pr. fane: [feltnavn i Airtable, overskrift i appen]
const FILTERS = {
  patterns:  [['Category', 'Kategori'], ['Tags', 'Tags']],
  materials: [['Hovedkategori', 'Hovedkategori'], ['Type', 'Type'], ['Colour', 'Farve']],
  hooks:     [['Type', 'Type'], ['Størrelse', 'Størrelse']],
};
const ui = { patterns: { q: '', sel: {} }, materials: { q: '', sel: {} }, hooks: { q: '', sel: {} } };

// Farver til prikken på knapperne i feltet "Colour". Ukendte farver får en neutral prik.
const S = (...c) => 'repeating-linear-gradient(90deg,' + c.map((x, i) => `${x} ${i * 5}px ${(i + 1) * 5}px`).join(',') + ')';
const COLORS = Object.fromEntries(Object.entries({
  'Blå': '#2F6FB5', 'Brun': '#6B4423', 'Callabaetis': '#A8A27A', 'Camel': '#C19A6B', 'Chartreuse': '#B7D52E',
  'Creme': '#F3E9C6', 'Dun': '#9A968A', 'Fuchsia': '#C2278B', 'Ginger': '#C58B3E',
  'Grizzly': S('#1c1c1c', '#f2f2f2', '#1c1c1c', '#f2f2f2'), 'Grøn': '#3F8F3F', 'Grå': '#8E8E8E', 'Gul': '#F2D024',
  'Guld': '#D4AF37', 'Gunsmoke': '#70767A', 'Gylden': '#E3B23C', 'Hvid': '#F7F7F2', 'Kingfisher': '#2A9FC4',
  'Klar': S('#e3eef4', '#fff', '#e3eef4', '#fff'), 'Kobber': '#B87333', 'Light Cahill': '#F0E2A8', 'Lilla': '#8E5BB5',
  'Lime': '#8BD13B', 'Natur': '#D6C29A', 'Olive': '#6B7A2F', 'Olive Dun': '#858B52', 'Oliven': '#6B7A2F',
  'Opal': S('#BFE3E8', '#F2C6DE', '#D5C8F0', '#CBEFD6'), 'Orange': '#F28C28', 'Peach': '#F6B38E', 'Pearl': '#E9E7E2',
  'Perlehøne': 'radial-gradient(#fff 0 1.4px,transparent 1.5px) 0 0/5px 5px,#33363A', 'Phatakorva': '#761d15',
  'Pink': '#F27AA8', 'Regnbue': S('#D32F2F', '#F28C28', '#F2D024', '#3F8F3F', '#2F6FB5', '#8E5BB5'), 'Rød': '#D32F2F',
  'Sort': '#1C1C1C', 'Sunburts': '#F5A623', 'Sølv': '#C0C0C0', 'Tan': '#D2B48C',
  'Variant': S('#6B4423', '#D2B48C', '#6B7A2F', '#8E8E8E'),
}).map(([k, v]) => [k.toLowerCase(), v]));
const dot = name => `<span class="dot" style="background:${COLORS[name.toLowerCase()] || 'var(--line)'}"></span>`;

// ---------- Lokal database (IndexedDB) ----------
const db = new Promise((res, rej) => {
  const r = indexedDB.open('fluer', 1);
  r.onupgradeneeded = () => {
    KEYS.forEach(k => r.result.createObjectStore(k, { keyPath: 'id' }));
    r.result.createObjectStore('images');   // nøgle "tabel:id", værdi Blob
    r.result.createObjectStore('meta');
  };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const run = (store, mode, fn) => db.then(d => new Promise((res, rej) => {
  const t = d.transaction(store, mode), r = fn(t.objectStore(store));
  t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
}));
const getAll = s => run(s, 'readonly', o => o.getAll());
const getOne = (s, k) => run(s, 'readonly', o => o.get(k));
const replaceAll = (s, items) => run(s, 'readwrite', o => { o.clear(); items.forEach(i => o.put(i)); });
const replaceImages = pairs => run('images', 'readwrite', o => { o.clear(); pairs.forEach(([k, b]) => o.put(b, k)); });

// ---------- Hent fra Airtable ----------
async function fetchTable(name) {
  const token = localStorage.getItem('at_token');
  let out = [], offset;
  do {
    const url = `https://api.airtable.com/v0/${BASE_ID}/${encodeURIComponent(name)}` + (offset ? `?offset=${offset}` : '');
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error(`${name}: Airtable svarede ${r.status}`);
    const j = await r.json();
    out.push(...j.records.map(x => ({ id: x.id, ...x.fields })));
    offset = j.offset;
  } while (offset);
  return out;
}
const pool = async (items, n, fn) => {
  const q = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); }));
};

async function sync() {
  if (!localStorage.getItem('at_token')) {
    const t = prompt('Indsæt Airtable-token (kun læseadgang):');
    if (!t) return;
    localStorage.setItem('at_token', t.trim());
  }
  const status = $('status');
  try {
    status.textContent = 'Henter data …';
    const data = {};
    for (const k of KEYS) data[k] = await fetchTable(T[k].table);
    // Billeder hentes nu, fordi Airtable-links udløber efter ca. 2 timer.
    // Vi bruger den mellemstore miniature for at spare plads på telefonen.
    const jobs = KEYS.flatMap(k => data[k].map(r => [k, r]))
      .filter(([k, r]) => r[T[k].img]?.[0]);
    const images = []; let done = 0, failed = 0, lastErr = '';
    await pool(jobs, 4, async ([k, r]) => {
      const a = r[T[k].img][0], url = a.thumbnails?.large?.url || a.url;
      try {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(resp.status);
        const b = await resp.blob();
        images.push([`${k}:${r.id}`, { type: b.type || 'image/jpeg', buf: await b.arrayBuffer() }]);
      } catch (err) { failed++; lastErr = err.message; }
      status.textContent = `Henter billeder ${++done}/${jobs.length} …`;
    });
    for (const k of KEYS) await replaceAll(k, data[k]);   // fuld udskiftning håndterer også sletninger
    await replaceImages(images);
    status.textContent = 'Opdateret ' + new Date().toLocaleString('da-DK') +
      (failed ? ` · ${failed} billeder kunne ikke hentes (${lastErr})` : '');
    route();
  } catch (e) {
    if (/ 40[13]/.test(e.message)) localStorage.removeItem('at_token');   // næste "Opdater" spørger igen
    status.textContent = 'Kunne ikke opdatere: ' + e.message + '. Tjek token, base-ID og tabelnavn.';
  }
}

// ---------- Hjælpere ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const txt = v => Array.isArray(v) ? v.map(txt).filter(Boolean).join(', ')
  : v && typeof v === 'object' ? (v.name ?? '') : (v ?? '');
const byId = {};
async function loadIndex() {
  for (const k of KEYS) (await getAll(k)).forEach(r => byId[r.id] = { ...r, _k: k });
}
const links = v => (Array.isArray(v) ? v : []).map(id => byId[id]).filter(Boolean);
const imgUrl = async (k, id) => {
  const v = await getOne('images', `${k}:${id}`);
  if (!v) return '';
  return URL.createObjectURL(v.buf ? new Blob([v.buf], { type: v.type }) : v);
};
const sub = (k, r) => k === 'patterns'
  ? txt([r.Category, r.Tags])
  : txt([r.Type, r.Colour, r.Size || r['Størrelse'], r.Lokation]);
const block = (title, html) => html ? `<h2>${title}</h2>${html}` : '';
const para = v => v ? `<p style="white-space:pre-wrap">${esc(txt(v))}</p>` : '';

// ---------- Visning ----------
const vals = (r, f) => [].concat(r[f] ?? [])
  .map(x => typeof x === 'object' ? x.name : (byId[x]?.Name ?? x)).map(String).filter(Boolean);

async function showList(k) {
  const all = await getAll(k), st = ui[k], thumbs = {};
  await Promise.all(all.map(async r => { thumbs[r.id] = await imgUrl(k, r.id); }));
  $('view').innerHTML = `<input type="search" id="q" placeholder="Søg" value="${esc(st.q)}"><div id="chips"></div><div id="rows"></div>`;

  const fieldNames = [...new Set(all.flatMap(r => Object.keys(r)))].filter(n => n !== 'id');
  $('chips').innerHTML = FILTERS[k].map(([f, label]) => {
    const opts = [...new Set(all.flatMap(r => vals(r, f)))].sort((a, b) => a.localeCompare(b, 'da', { numeric: true }));
    return opts.length ? `<small class="lbl">${label}</small><div class="chips">` +
      opts.map(o => `<button class="chip${st.sel[f] === o ? ' on' : ''}" data-f="${esc(f)}" data-v="${esc(o)}">${f === 'Colour' ? dot(o) : ''}${esc(o)}</button>`).join('') + '</div>'
      : (all.length ? `<small class="lbl">${label}: feltet «${esc(f)}» findes ikke eller er tomt. Felter i data: ${esc(fieldNames.join(', '))}</small>` : '');
  }).join('');

  const drawRows = () => {
    const items = all
      .filter(r => JSON.stringify(r).toLowerCase().includes(st.q.toLowerCase()))
      .filter(r => Object.entries(st.sel).every(([f, v]) => !v || vals(r, f).includes(v)))
      .sort((a, b) => txt(a.Name).localeCompare(txt(b.Name), 'da'));
    $('rows').innerHTML = items.map(r => `<a class="row" href="#/${k}/${r.id}">
      ${thumbs[r.id] ? `<img src="${thumbs[r.id]}" alt="">` : '<span class="ph"></span>'}
      <span>${esc(r.Name)}<small>${esc(sub(k, r))}</small></span></a>`).join('')
      || `<p>${all.length ? 'Ingen match.' : 'Ingen data endnu. Tryk "Opdater", mens du har net.'}</p>`;
  };
  $('q').oninput = e => { st.q = e.target.value; drawRows(); };
  $('chips').onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    const { f, v } = b.dataset;
    st.sel[f] = st.sel[f] === v ? '' : v;          // tryk igen for at fjerne valget
    b.parentElement.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', st.sel[f] === c.dataset.v));
    drawRows();
  };
  drawRows();
}

async function showPattern(r) {
  const u = await imgUrl('patterns', r.id);
  const mats = links(r.Materials).map(m =>
    `<li><a href="#/materials/${m.id}">${esc(m.Name)}</a> <small>${esc(txt([m.Colour, m.Size]))}</small></li>`).join('');
  const hooks = links(r.Hook).map(h =>
    `<li><a href="#/hooks/${h.id}">${esc(h.Name)}</a> <small>${esc(txt([h.Type, h['Størrelse']]))}</small></li>`).join('');
  const tags = [].concat(r.Tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('');
  const ext = [['Source', 'Kilde'], ['Video', 'Video']].filter(([f]) => r[f])
    .map(([f, l]) => `<a href="${esc(r[f])}">${l}</a>`).join(' · ');
  return `${u ? `<img class="hero" src="${u}" alt="">` : ''}
    ${para(r.Intro)}${tags}
    ${block('Kroge', hooks && `<ul>${hooks}</ul>`)}
    ${block('Materialer', (mats && `<ul>${mats}</ul>`) + para(r['Materials text']))}
    ${block('Fremgangsmåde', para(r.Instructions))}
    ${block('Beskrivelse', para(r.Description))}
    ${block('Noter', para(r.Notes))}
    ${block('Ophav', para(r.Originator))}
    ${ext ? `<p>${ext} <small>(kræver net)</small></p>` : ''}`;
}

async function showItem(k, r) {
  const u = await imgUrl(k, r.id);
  const fields = ['Hovedkategori', 'Type', 'Colour', 'Size', 'Størrelse', 'Status', 'Lokation', 'Vendor', 'Supplier', 'Notes']
    .filter(f => r[f]).map(f => `<dt>${f}</dt><dd>${esc(txt(r[f]))}</dd>`).join('');
  const used = links(r['Flue Mønstre']).map(p => `<li><a href="#/patterns/${p.id}">${esc(p.Name)}</a></li>`).join('');
  return `${u ? `<img class="hero" src="${u}" alt="">` : ''}<dl>${fields}</dl>${block('Bruges i', used && `<ul>${used}</ul>`)}`;
}

let curKey = 'patterns';
async function route() {
  await loadIndex();
  const [, k = 'patterns', id] = location.hash.split('/');
  const key = KEYS.includes(k) ? k : 'patterns';
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.hash === '#/' + key));
  const r = id && byId[id];
  curKey = key;
  $('reset').hidden = !!r;
  if (!r) return showList(key);
  const body = key === 'patterns' ? await showPattern(r) : await showItem(key, r);
  $('view').innerHTML = `<button class="ghost" onclick="history.back()">‹ Tilbage</button><h2 style="margin-top:.2rem">${esc(r.Name)}</h2>${body}`;
  window.scrollTo(0, 0);
}
$('ver').textContent = 'Version 12';   // erstatter teksten fra index.html, når app.js er indlæst
window.onhashchange = route;
$('sync').onclick = sync;
$('reset').onclick = () => { ui[curKey] = { q: '', sel: {} }; route(); };
route();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
