import { type ReactNode, useState } from 'react';
import type { LevelReportReason } from '@race/net/reportRules';
import type { AdminRaceChecks, AdminRaceLevel, AdminRaceLevelReport } from '@server/admin-api';
import { api } from '../../api';
import { Button, Card, ErrorBox, PageHeader, Spinner, toast, toastError } from '../../components/ui';
import { ago, count, dateTime, num } from '../../lib/format';
import { useLoad } from '../../lib/hooks';
import { openChecksStore } from '../../lib/store';
import { LevelButtons, LevelLink, LevelPill, PlayerLink, PlayerPills } from './parts';

/** Players' levels that wait for an admin: new ones, which nobody else sees yet, and ones players reported. */
export function Checks() {
  const list = useLoad(() => api.get<AdminRaceChecks>('/race/checks'), []);
  const d = list.data;
  const again = (): void => void list.reload();
  return (
    <>
      <PageHeader title="Levels to check" />
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      {!d ? (
        list.loading && <Spinner />
      ) : (
        <div className={list.loading ? 'stale' : ''}>
          <Card title={`Waiting for approval (${num(d.open.waiting)})`}>
            <p className="muted small">
              Other players don't see a new level until you approve it: look at its name and its maker's. The game tells its maker what you decided, and an approved name can't be
              changed by them any more.
            </p>
            {d.waiting.length === 0 ? (
              <p className="muted">No new levels.</p>
            ) : (
              <div className="list">
                {d.waiting.map((l) => (
                  <CheckRow key={l.id} level={l} buttons={<LevelButtons level={l} onChange={again} inList />} />
                ))}
              </div>
            )}
            {d.waiting.length < d.open.waiting && <p className="muted small list-note">The first {num(d.waiting.length)}: the others come up as you go through these.</p>}
          </Card>
          <Card title={`Reported by players (${num(d.open.reported)})`}>
            <p className="muted small">
              Players found something inappropriate about these. Another name puts away the reports about the name; unpublishing or removing a level puts away all of them.
            </p>
            {d.reported.length === 0 ? (
              <p className="muted">No reported levels.</p>
            ) : (
              <div className="list">
                {d.reported.map(({ level, count: n, reports }) => (
                  <CheckRow
                    key={level.id}
                    level={level}
                    buttons={
                      <>
                        <KeepButton level={level} onDone={again} />
                        <LevelButtons level={level} onChange={again} />
                      </>
                    }
                  >
                    <LevelReportList reports={reports} />
                    {reports.length < n && (
                      <p className="muted small list-note">
                        The latest {num(reports.length)} of {num(n)}.
                      </p>
                    )}
                  </CheckRow>
                ))}
              </div>
            )}
            {d.reported.length < d.open.reported && <p className="muted small list-note">The first {num(d.reported.length)}: the others come up as you go through these.</p>}
          </Card>
        </div>
      )}
    </>
  );
}

/** A player's level with what an admin needs to know about it, and what they can do. */
function CheckRow({ level: l, buttons, children }: { level: AdminRaceLevel; buttons: ReactNode; children?: ReactNode }) {
  return (
    <div className="list-row">
      <div className="grow">
        <div className="row-title">
          <LevelLink level={l} /> {l.status === 'hidden' && <LevelPill level={l} />}
        </div>
        <div className="row-meta">
          {l.creator && (
            <span>
              made by <PlayerLink user={l.creator} /> <PlayerPills player={l.creator} />
            </span>
          )}
          <span title={dateTime(l.createdAt)}>{ago(l.createdAt)}</span>
          <span>{l.place}</span>
          <span>{count(l.price, 'coin')} to open</span>
          {l.opened > 0 && <span>opened by {num(l.opened)}</span>}
        </div>
      </div>
      <div className="row-actions">{buttons}</div>
      {children && <div className="row-more">{children}</div>}
    </div>
  );
}

/** Nothing wrong with it: puts away what players reported, and the level stays as it is. */
export function KeepButton({ level, onDone }: { level: AdminRaceLevel; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const keep = async (): Promise<void> => {
    setBusy(true);
    try {
      await api.post(`/race/levels/${level.id}/reports/close`);
      openChecksStore.refresh().catch(() => undefined);
      toast(`“${level.name}” stays as it is`);
      onDone();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button small busy={busy} title="Nothing wrong with it: puts the reports away" onClick={keep}>
      Keep as it is
    </Button>
  );
}

const REASON_TEXT: Record<LevelReportReason, string> = { name: "The level's name", maker: "Its maker's name", other: 'Something else' };

/** What players found inappropriate about a level, newest first. */
export function LevelReportList({ reports }: { reports: AdminRaceLevelReport[] }) {
  return (
    <ul className="level-reports">
      {reports.map((r) => (
        <li key={r.id}>
          <strong>{REASON_TEXT[r.reason]}</strong>
          {r.message && <p dir="auto">{r.message}</p>}
          <span className="muted small">
            {r.user ? (
              <>
                <PlayerLink user={r.user} /> <PlayerPills player={r.user} />
              </>
            ) : (
              'A guest'
            )}
            {' · '}
            <span title={dateTime(r.createdAt)}>{ago(r.createdAt)}</span>
            {r.closedAt && ` · ${r.closedBy ?? 'an admin'} dealt with it ${ago(r.closedAt)}`}
          </span>
        </li>
      ))}
    </ul>
  );
}
