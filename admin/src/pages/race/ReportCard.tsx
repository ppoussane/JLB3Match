import { useState } from 'react';
import { MAX_REPORT_ANSWER, type AdminRaceReport } from '@server/admin-api';
import { api } from '../../api';
import { Button, toast, toastError } from '../../components/ui';
import { ago, dateTime, num } from '../../lib/format';
import { openReportsStore } from '../../lib/store';
import { LevelLink, PlayerLink, PlayerPills } from './parts';

/** Reports one under the other; `onChange` after one was answered, put away or taken out again. */
export function ReportList({ reports, onChange }: { reports: AdminRaceReport[]; onChange: (r: AdminRaceReport) => void }) {
  return (
    <div className="list">
      {reports.map((r) => (
        <ReportCard key={r.id} report={r} onChange={onChange} />
      ))}
    </div>
  );
}

const LANGUAGE = { en: 'English', fa: 'Persian' } as const;

/** A bug a player reported, what it's about, and the answer they got, or the box to write one. */
function ReportCard({ report: r, onChange }: { report: AdminRaceReport; onChange: (r: AdminRaceReport) => void }) {
  const [text, setText] = useState('');
  /** Writing another answer in place of the one they got. */
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState<'answer' | 'status' | null>(null);
  const writing = r.status === 'open' || again;

  const act = async (what: 'answer' | 'status', send: () => Promise<{ report: AdminRaceReport }>, done: string): Promise<void> => {
    setBusy(what);
    try {
      const { report } = await send();
      setAgain(false);
      setText('');
      toast(done);
      openReportsStore.refresh().catch(() => undefined);
      onChange(report);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };
  const answer = (): Promise<void> => act('answer', () => api.post(`/race/reports/${r.id}/answer`, { answer: text.trim() }), `${r.user.username} gets your answer in the game`);
  const put = (status: 'open' | 'closed'): Promise<void> =>
    act('status', () => api.put(`/race/reports/${r.id}`, { status }), status === 'closed' ? 'Closed without an answer' : 'Waiting for an answer again');

  return (
    <article className={`report report-${r.status}`}>
      <header>
        <span className="row-title">
          <PlayerLink user={r.user} /> <PlayerPills player={r.user} />
        </span>
        <span title={dateTime(r.createdAt)}>{ago(r.createdAt)}</span>
        {r.level && (
          <span>
            Level: <LevelLink level={r.level} />
          </span>
        )}
        {r.vehicle && <span>Vehicle: {r.vehicle.name}</span>}
        {!r.level && !r.vehicle && <span>General topic</span>}
        <span>{r.device}</span>
      </header>
      <p className="report-text" dir="auto">
        {r.message}
      </p>
      {r.answer !== null && !again && (
        <div className="report-answer">
          <span className="muted small">
            {r.answeredBy ?? 'An admin'} answered {ago(r.answeredAt)}
          </span>
          <p dir="auto">{r.answer}</p>
        </div>
      )}
      {writing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) void answer();
          }}
        >
          <textarea
            dir="auto"
            rows={3}
            maxLength={MAX_REPORT_ANSWER}
            aria-label={`Answer to ${r.user.username}`}
            placeholder={`Answer ${r.user.username} (their game is in ${LANGUAGE[r.lang]})`}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="report-actions">
            <Button type="submit" small kind="primary" busy={busy === 'answer'} disabled={!text.trim() || busy !== null}>
              Send answer
            </Button>
            {again ? (
              <Button
                small
                kind="ghost"
                disabled={busy !== null}
                onClick={() => {
                  setAgain(false);
                  setText('');
                }}
              >
                Keep the old one
              </Button>
            ) : (
              <Button small kind="ghost" busy={busy === 'status'} disabled={busy !== null} onClick={() => put('closed')}>
                Close without an answer
              </Button>
            )}
            <span className="muted small">
              They see it in the game's notifications.{text.length > MAX_REPORT_ANSWER * 0.8 && ` ${num(MAX_REPORT_ANSWER - text.length)} letters left.`}
            </span>
          </div>
        </form>
      )}
      {!writing && (
        <div className="report-actions">
          {r.status === 'answered' ? (
            <Button
              small
              onClick={() => {
                setText(r.answer ?? '');
                setAgain(true);
              }}
            >
              Change the answer
            </Button>
          ) : (
            <>
              <span className="muted small">Closed without an answer.</span>
              <Button small busy={busy === 'status'} onClick={() => put('open')}>
                Open again
              </Button>
            </>
          )}
        </div>
      )}
    </article>
  );
}
