'use client';
import Link from 'next/link';
import { hasRole, isProgramOfficer, isProgramReader } from '@/lib/context';
import { caseHref } from '@/lib/base-path';
import { loadAssessmentCategories, loadQueue, reviewItem } from '@/lib/review';
import { useLoad } from '@/lib/use-load';
import { COMPONENT_STATUS, CONFERENCE_STATUS, ENCOUNTER_PARTICIPATION, ENTRY_STATUS, PROCEDURE_PARTICIPATION, formatDate, settingLabel } from '@/lib/labels';
import { useAppContext } from '@/components/AuthGate';
import { conferenceHref } from '@/components/ConferenceCard';
import { Loaded } from '@/components/Loading';
import { ReviewControls } from '@/components/ReviewControls';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui';

const YL = ['', 'YL I', 'YL II', 'YL III'];

export function ValidationView() {
  const ctx = useAppContext();
  const reader = isProgramReader(ctx);
  const canReview = !!ctx.consultant || isProgramOfficer(ctx) || hasRole(ctx, 'system_admin');
  const state = useLoad(() => Promise.all([loadQueue(reader), loadAssessmentCategories()]), [reader]);
  if (!canReview && !reader) return <EmptyState title="Validation is for consultants and the training officers" />;
  return (
    <div className="space-y-4">
      <PageHeader title="Validation" subtitle="Verify, return or reject each activity on its own. Only verified activities count toward Annex A targets." />
      <Loaded state={state}>
        {([q, categories]) => {
          const total = q.cases.length + q.procedures.length + q.readings.length;
          return (
            <>
              {reader && q.conferences.length ? (
                <Card title={`Conference records to review (${q.conferences.length})`}>
                  <ul className="divide-y divide-line">
                    {q.conferences.map((c) => (
                      <li key={c.id}>
                        <Link href={conferenceHref(c.id)} className="flex items-center justify-between gap-3 py-2 text-sm">
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-ink">{c.title}</span>
                            <span className="text-xs text-muted">{formatDate(c.conference_date)} · {c.type?.name}</span>
                          </span>
                          <Badge tone={CONFERENCE_STATUS[c.status]?.tone}>{CONFERENCE_STATUS[c.status]?.label}</Badge>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : null}
              {total === 0 ? (
                <EmptyState title="Nothing waiting for your review">
                  Entries appear here when a resident names you as supervising consultant{isProgramOfficer(ctx) || hasRole(ctx, 'system_admin') ? ', or for any resident while you hold a reviewing role' : ''}. Your own entries never appear.
                </EmptyState>
              ) : null}
              {q.cases.map((c) => (
                <Card key={c.id} title={c.diagnosis ?? 'Case'} action={<Link href={caseHref(c.id)} className="text-sm font-semibold text-accent">Open case</Link>}>
                  <p className="text-sm text-ink">
                    <span className="font-semibold">{c.resident}</span> <span className="text-muted">· {YL[c.year_level]}</span>
                  </p>
                  <p className="text-xs text-muted">
                    {formatDate(c.encounter_date)} · <span className="font-mono">{c.reference_code}</span> · {settingLabel(c.setting)} · {c.resident_role}
                    {c.is_follow_up ? ' · follow-up' : ''}
                  </p>
                  {c.chief_complaint ? <p className="mt-1 text-xs text-muted">Chief complaint: {c.chief_complaint}</p> : null}
                  <div className="mt-1"><Badge tone={ENTRY_STATUS[c.status]?.tone}>{ENTRY_STATUS[c.status]?.label}</Badge></div>
                  <ul className="mt-3 divide-y divide-line border-t border-line">
                    {c.links.map((l) => (
                      <li key={l.id} className="py-3">
                        <div className="flex items-start justify-between gap-3 text-sm">
                          <div className="min-w-0">
                            <div className="font-medium text-ink">{l.item_name}</div>
                            <div className="text-xs text-muted">
                              {l.domain}
                              {l.claimed_participation ? ` · claimed: ${ENCOUNTER_PARTICIPATION[l.claimed_participation]}` : ''}
                            </div>
                          </div>
                          <Badge tone={COMPONENT_STATUS[l.status]?.tone}>{COMPONENT_STATUS[l.status]?.label}</Badge>
                        </div>
                        {l.status === 'claimed' ? (
                          <ReviewControls
                            label={`${l.item_name} (${c.resident})`}
                            participation={l.claimed_participation}
                            categories={categories}
                            submit={(d, o) => reviewItem('link', l.id, d, o)}
                          />
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
              {q.procedures.length ? (
                <Card title="Procedures">
                  <ul className="divide-y divide-line">
                    {q.procedures.map((p) => (
                      <li key={p.id} className="py-3 text-sm">
                        <div className="font-medium text-ink">{p.item_name}</div>
                        <div className="text-xs text-muted">
                          {p.resident} · {formatDate(p.performed_on)} · claimed: {PROCEDURE_PARTICIPATION[p.participation]}
                          {p.attempts ? ` · ${p.attempts} attempt${p.attempts > 1 ? 's' : ''}` : ''}
                          {p.outcome ? ` · ${p.outcome}` : ''}
                        </div>
                        {p.encounter_id ? <Link href={caseHref(p.encounter_id)} className="text-xs font-semibold text-accent">Open linked case</Link> : null}
                        <ReviewControls
                          label={`${p.item_name} (${p.resident})`}
                          participation={p.participation}
                          needsParticipation
                          procedureScale
                          categories={categories}
                          submit={(d, o) => reviewItem('procedure', p.id, d, o)}
                        />
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : null}
              {q.readings.length ? (
                <Card title="Test interpretations">
                  <ul className="divide-y divide-line">
                    {q.readings.map((r) => (
                      <li key={r.id} className="py-3 text-sm">
                        <div className="font-medium text-ink">{r.item_name}</div>
                        <div className="text-xs text-muted">
                          {r.resident} · {formatDate(r.performed_on)} ·{' '}
                          {[r.observed && 'observed', r.explained_indication && 'explained indication', r.interpreted && 'interpreted', r.correlated_clinically && 'correlated'].filter(Boolean).join(', ')}
                        </div>
                        {r.encounter_id ? <Link href={caseHref(r.encounter_id)} className="text-xs font-semibold text-accent">Open linked case</Link> : null}
                        <ReviewControls label={`${r.item_name} (${r.resident})`} categories={categories} submit={(d, o) => reviewItem('reading', r.id, d, o)} />
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : null}
            </>
          );
        }}
      </Loaded>
    </div>
  );
}
