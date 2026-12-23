'use client';

import { useMemo, useState } from 'react';
import Papa from 'papaparse';
import { normalizePhone } from '@/lib/phone';

type Row = Record<string, string>;
type Mapping = { phone: string; name: string; company: string; email: string };

const GUESS: Record<keyof Mapping, RegExp> = {
  phone: /^(tlf|telefon|phone|mobil|mobile|nummer|number|tel)/i,
  name: /^(navn|name|kontakt|contact|fornavn|first)/i,
  company: /^(firma|virksomhed|company|selskab|organisation)/i,
  email: /^(e-?mail|mail)/i,
};

const FIELDS: { key: keyof Mapping; label: string; required?: boolean }[] = [
  { key: 'phone', label: 'Telefon', required: true },
  { key: 'name', label: 'Navn' },
  { key: 'company', label: 'Firma' },
  { key: 'email', label: 'E-mail' },
];

/** Læser filen som UTF-8 og falder tilbage til Windows-1252 (typisk for CSV fra dansk Excel). */
async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buf);
  return utf8.includes('�') ? new TextDecoder('windows-1252').decode(buf) : utf8;
}

export default function ImportDialog({ onClose, onImported }: { onClose: () => void; onImported: (listId: number) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [mapping, setMapping] = useState<Mapping>({ phone: '', name: '', company: '', email: '' });
  const [listName, setListName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    const text = await readText(file);
    const parsed = Papa.parse<Row>(text, { header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.trim() });
    const cols = (parsed.meta.fields ?? []).filter(Boolean);
    if (!cols.length || !parsed.data.length) {
      setError('Filen ser tom ud. Den skal være en CSV-fil med en overskriftsrække.');
      return;
    }
    const m: Mapping = { phone: '', name: '', company: '', email: '' };
    (Object.keys(GUESS) as (keyof Mapping)[]).forEach((k) => { m[k] = cols.find((c) => GUESS[k].test(c)) ?? ''; });
    setColumns(cols);
    setRows(parsed.data);
    setMapping(m);
    setListName(file.name.replace(/\.[^.]+$/, ''));
  }

  const valid = useMemo(
    () => (mapping.phone ? rows.filter((r) => normalizePhone(r[mapping.phone])).length : 0),
    [rows, mapping.phone],
  );

  async function submit() {
    setBusy(true);
    setError(null);
    const used = new Set(Object.values(mapping).filter(Boolean));
    const leads = rows.map((r) => {
      const extra: Row = {};
      for (const c of columns) if (!used.has(c) && r[c]) extra[c] = r[c];
      return {
        phone: r[mapping.phone],
        name: mapping.name ? r[mapping.name] : '',
        company: mapping.company ? r[mapping.company] : '',
        email: mapping.email ? r[mapping.email] : '',
        extra,
      };
    });
    try {
      const res = await fetch('/api/lists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: listName, leads }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import fejlede');
      onImported(data.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import fejlede');
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Upload leadliste">
        <h2>Upload leadliste</h2>
        {!rows.length ? (
          <label className="dropzone">
            <input type="file" accept=".csv,.txt,text/csv" onChange={(e) => onFile(e.target.files?.[0])} />
            <strong>Vælg en CSV-fil</strong>
            <span>Første række skal være overskrifter, og der skal være en kolonne med telefonnumre. Danske numre på 8 cifre får automatisk +45.</span>
          </label>
        ) : (
          <>
            <label className="field">
              <span>Listens navn</span>
              <input value={listName} onChange={(e) => setListName(e.target.value)} />
            </label>
            <div className="mapgrid">
              {FIELDS.map((f) => (
                <label className="field" key={f.key}>
                  <span>{f.label}{f.required ? ' *' : ''}</span>
                  <select value={mapping[f.key]} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })}>
                    <option value="">— ingen —</option>
                    {columns.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <p className="hint">
              {rows.length} rækker i filen · <strong>{valid}</strong> med gyldigt telefonnummer
              {mapping.phone && valid < rows.length ? ` · ${rows.length - valid} springes over` : ''}
            </p>
          </>
        )}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button className="btn" onClick={onClose}>Annullér</button>
          {rows.length > 0 && (
            <button className="btn primary" disabled={busy || !valid || !listName.trim()} onClick={submit}>
              {busy ? 'Importerer…' : `Importér ${valid} leads`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
