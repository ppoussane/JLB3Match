import type { AdminRaceReportsResponse, AdminRaceReportStatus } from '@server/admin-api';
import { api } from '../../api';
import { ErrorBox, PageHeader, Pager, Spinner, Tabs } from '../../components/ui';
import { count, num } from '../../lib/format';
import { useLoad } from '../../lib/hooks';
import { useQuery } from '../../router';
import { ReportList } from './ReportCard';

const SIZE = 20;

type Tab = AdminRaceReportStatus | 'all';
const NONE: Record<Tab, string> = {
  open: 'No bug reports are waiting for an answer.',
  answered: "You haven't answered any bug reports yet.",
  closed: 'No bug reports were closed without an answer.',
  all: 'No bug reports yet. Players send them from the game: Report a bug.',
};

/** The bugs players reported: those waiting for an answer first. */
export function Reports() {
  const [q, set] = useQuery({ status: 'open', from: '0' });
  const from = Number(q.from) || 0;
  const list = useLoad(
    () => api.get<AdminRaceReportsResponse>(`/race/reports?${new URLSearchParams({ status: q.status === 'all' ? '' : q.status, offset: String(from), limit: String(SIZE) })}`),
    [q.status, from],
  );
  const d = list.data;
  return (
    <>
      <PageHeader title="Bug reports" />
      <div className="toolbar">
        <Tabs
          label="Which reports"
          value={q.status as Tab}
          options={[
            ['open', d?.open ? `Waiting (${num(d.open)})` : 'Waiting'],
            ['answered', 'Answered'],
            ['closed', 'Closed'],
            ['all', 'All'],
          ]}
          onChange={(status) => set({ status })}
        />
        {d && q.status !== 'open' && <span className="muted">{count(d.total, 'report')}</span>}
      </div>
      {list.error && <ErrorBox error={list.error} onRetry={list.reload} />}
      {!d ? (
        list.loading && <Spinner />
      ) : (
        <div className={list.loading ? 'stale' : ''}>
          {d.reports.length === 0 ? <p className="muted">{NONE[q.status as Tab] ?? NONE.all}</p> : <ReportList reports={d.reports} onChange={() => void list.reload()} />}
          <Pager from={from} size={SIZE} total={d.total} onChange={(n) => set({ from: String(n) })} />
        </div>
      )}
    </>
  );
}
