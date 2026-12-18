'use client';
import { useState } from 'react';
import type { ParticipantInput, People } from '@/lib/conferences';
import { CONFERENCE_ROLES, type ConferenceRole } from '@/lib/labels';
import { btn, field } from './ui';

const YL = ['', 'YL I', 'YL II', 'YL III'];

/** Pick a duty (role) and who holds it: a resident, a consultant, or someone from outside the department. */
export function DutyPicker({ people, onAdd, busy }: { people: People; onAdd: (p: ParticipantInput) => void; busy?: boolean }) {
  const [role, setRole] = useState<ConferenceRole>('moderator');
  const [who, setWho] = useState('');
  const [externalName, setExternalName] = useState('');
  const [affiliation, setAffiliation] = useState('');
  const add = () => {
    if (!who) return;
    if (who === 'external') {
      if (!externalName.trim()) return;
      onAdd({ role, external_name: externalName.trim(), external_affiliation: affiliation.trim() || undefined });
      setExternalName('');
      setAffiliation('');
    } else {
      const [kind, id] = who.split(':');
      onAdd(kind === 'r' ? { role, resident_id: id } : { role, consultant_id: id });
    }
    setWho('');
  };
  return (
    <div className="space-y-2 rounded-lg border border-line p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label htmlFor="duty-role" className={field.label}>Duty</label>
          <select id="duty-role" className={field.input} value={role} onChange={(e) => setRole(e.target.value as ConferenceRole)}>
            {CONFERENCE_ROLES.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="duty-person" className={field.label}>Person</label>
          <select id="duty-person" className={field.input} value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Choose…</option>
            <optgroup label="Residents">
              {people.residents.map((r) => (
                <option key={r.id} value={`r:${r.id}`}>{r.name} ({YL[r.year_level]})</option>
              ))}
            </optgroup>
            <optgroup label="Consultants">
              {people.consultants.map((c) => (
                <option key={c.id} value={`c:${c.id}`}>{c.full_name}{c.subspecialty ? ` (${c.subspecialty})` : ''}</option>
              ))}
            </optgroup>
            <option value="external">Someone from outside the department…</option>
          </select>
        </div>
      </div>
      {who === 'external' ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input aria-label="Name" placeholder="Name and title, e.g. Dr. A. Santos" className={field.input} value={externalName} onChange={(e) => setExternalName(e.target.value)} maxLength={120} />
          <input aria-label="Affiliation" placeholder="Affiliation (optional)" className={field.input} value={affiliation} onChange={(e) => setAffiliation(e.target.value)} maxLength={120} />
        </div>
      ) : null}
      <button type="button" className={btn.secondary} onClick={add} disabled={busy || !who || (who === 'external' && !externalName.trim())}>
        Add duty
      </button>
    </div>
  );
}
