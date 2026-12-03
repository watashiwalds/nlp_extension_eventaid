import fs from 'node:fs';

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        inQuotes = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\r' && text[i + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function auditCsv(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const rows = parseCsv(raw);
  const header = rows[0];
  const data = rows.slice(1).filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ''));
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));

  const badRowCols = data.filter((r) => r.length !== header.length).length;
  const bySplit = {};
  const byTask = {};
  const byUnit = {};
  const bySource = {};
  const byGroup = {};
  const seenText = new Map();
  const exactDups = [];
  const timeLogicBugs = [];

  for (const r of data) {
    const sp = r[idx.split];
    const sl = r[idx.schedule_label];
    const tl = r[idx.task_label];
    const tu = r[idx.text_unit];
    const st = r[idx.source_type];
    const grp = r[idx.template_group];
    const text = r[idx.text];
    const id = r[idx.sample_id];

    bySplit[sp] = bySplit[sp] || { pos: 0, neg: 0, total: 0 };
    bySplit[sp][sl === '1' ? 'pos' : 'neg']++;
    bySplit[sp].total++;

    byTask[tl] = (byTask[tl] || 0) + 1;
    byUnit[tu] = (byUnit[tu] || 0) + 1;
    bySource[st] = (bySource[st] || 0) + 1;

    byGroup[grp] = byGroup[grp] || new Set();
    byGroup[grp].add(sp);

    const norm = text.trim().toLowerCase().replace(/\s+/g, ' ');
    if (seenText.has(norm)) {
      exactDups.push([seenText.get(norm), id, text.slice(0, 60)]);
    } else {
      seenText.set(norm, id);
    }

    if (
      /sáng\s+.*\b(1[3-9]|2[0-3]):\d{2}\b/i.test(text) ||
      /chiều\s+.*\b0?[1-9]:\d{2}\b/i.test(text) ||
      /tối\s+.*\b0?[1-9]:\d{2}\b/i.test(text)
    ) {
      timeLogicBugs.push([id, text]);
    }
  }

  const leaks = Object.entries(byGroup).filter(([, s]) => s.size > 1);
  return {
    header,
    total: data.length,
    badRowCols,
    bySplit,
    byTask,
    byUnit,
    bySource,
    uniqueGroups: Object.keys(byGroup).length,
    leaks,
    exactDups,
    timeLogicBugs,
  };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('audit_dataset.mjs')) {
  const res = auditCsv(process.argv[2] || 'schedule_filter_dataset.csv');
  console.log(JSON.stringify(res, null, 2));
}
