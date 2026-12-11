/**
 * B-15 Admin screens (FR-08): login, rooms, people, opening hours, WiFi CSV import, retrain, audit log.
 * The token lives in memory only (api/client.ts), so reloading the page logs you out. That is on purpose:
 * scripts on the page cannot steal a token from localStorage if it is never there.
 */
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router-dom';
import { adminSession, api, ApiError } from '../../api/client';
import type { Location, LocationType, Person } from '../../api/types';
import { Button, Card, ErrorBox, floorLabel, Screen, Spinner } from '../../components/ui';
import { foldTr } from '../../lib/text';
import { useAsync } from '../../lib/useAsync';

const input =
  'min-h-touch w-full rounded-xl bg-cardHi px-3 text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue';

export function AdminLogin() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [user, setUser] = useState('');
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.admin.login(user, pw);
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? t('admin.badLogin') : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={t('admin.login')} menu={false}>
      <Card>
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          <div>
            <label htmlFor="adm-user" className="text-sm text-text2">
              {t('admin.username')}
            </label>
            <input id="adm-user" autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} className={input} />
          </div>
          <div>
            <label htmlFor="adm-pw" className="text-sm text-text2">
              {t('admin.password')}
            </label>
            <input id="adm-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} className={input} />
          </div>
          {error && <ErrorBox message={error} />}
          <Button type="submit" disabled={busy || !user || !pw} className="w-full">
            {t('admin.signIn')}
          </Button>
        </form>
      </Card>
    </Screen>
  );
}

const TYPES: LocationType[] = ['classroom', 'office', 'lab', 'amphitheatre', 'studio', 'meeting', 'library', 'study', 'wc', 'prayer', 'kitchenette', 'cafe', 'technical', 'storage', 'other'];

function LocationEditor({ loc, onSaved, onCancel }: { loc: Location; onSaved: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState({ name: loc.name, nameTr: loc.nameTr ?? '', type: loc.type, accessible: loc.accessible });
  const [hours, setHours] = useState(JSON.stringify(loc.openingHours ?? {}, null, 1));
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    try {
      await api.admin.updateLocation(loc.locationId, draft);
      const parsed = JSON.parse(hours || '{}') as Record<string, string>;
      if (JSON.stringify(parsed) !== JSON.stringify(loc.openingHours ?? {})) await api.admin.updateHours(loc.locationId, parsed);
      onSaved();
    } catch (e) {
      setError(e instanceof SyntaxError ? t('admin.badHours') : e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Card className="space-y-2 border border-blue/40">
      <p className="font-mono text-red">{loc.code}</p>
      <label className="block text-sm text-text2">
        {t('admin.nameEn')}
        <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={input} />
      </label>
      <label className="block text-sm text-text2">
        {t('admin.nameTr')}
        <input value={draft.nameTr} onChange={(e) => setDraft({ ...draft, nameTr: e.target.value })} className={input} />
      </label>
      <label className="block text-sm text-text2">
        {t('admin.type')}
        <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as LocationType })} className={input}>
          {TYPES.map((x) => (
            <option key={x} value={x}>
              {t(`types.${x}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={draft.accessible === true} onChange={(e) => setDraft({ ...draft, accessible: e.target.checked })} />
        {t('admin.accessible')}
      </label>
      <label className="block text-sm text-text2">
        {t('admin.hours')}
        <textarea value={hours} onChange={(e) => setHours(e.target.value)} rows={3} className={`${input} py-2 font-mono text-xs`} placeholder='{"Mon-Fri": "08:30-22:00"}' />
      </label>
      {error && <ErrorBox message={error} />}
      <div className="flex gap-2">
        <Button onClick={() => void save()}>{t('admin.save')}</Button>
        <Button variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </Card>
  );
}

function RoomsTab() {
  const { t } = useTranslation();
  const list = useAsync(() => api.admin.locations(), []);
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const rows = (list.data ?? []).filter((l) => !filter || foldTr(`${l.code} ${l.name} ${l.nameTr ?? ''}`).includes(foldTr(filter)));
  return (
    <div className="space-y-3">
      <label className="block text-sm text-text2">
        {t('admin.filter')}
        <input value={filter} onChange={(e) => setFilter(e.target.value)} className={input} />
      </label>
      {list.loading && <Spinner label={t('common.loading')} />}
      {list.error && <ErrorBox message={list.error.message} onRetry={list.reload} />}
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{t('admin.rooms')}</caption>
        <thead className="text-text2">
          <tr>
            <th scope="col">{t('admin.code')}</th>
            <th scope="col">{t('admin.nameEn')}</th>
            <th scope="col">{t('admin.floor')}</th>
            <th scope="col">
              <span className="sr-only">{t('admin.edit')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 60).map((l) =>
            editing === l.locationId ? (
              <tr key={l.locationId}>
                <td colSpan={4}>
                  <LocationEditor
                    loc={l}
                    onCancel={() => setEditing(null)}
                    onSaved={() => {
                      setEditing(null);
                      list.reload();
                    }}
                  />
                </td>
              </tr>
            ) : (
              <tr key={l.locationId} className="border-t border-cardHi">
                <td className="py-2 font-mono text-red">{l.code}</td>
                <td>{l.name}</td>
                <td className="font-mono">{floorLabel(l.floor)}</td>
                <td className="text-right">
                  <Button variant="ghost" onClick={() => setEditing(l.locationId)} aria-label={`${t('admin.edit')} ${l.code}`}>
                    {t('admin.edit')}
                  </Button>
                </td>
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

function PeopleTab() {
  const { t } = useTranslation();
  const list = useAsync(() => api.admin.people(), []);
  const [editing, setEditing] = useState<Person | null>(null);
  const save = async () => {
    if (!editing) return;
    await api.admin.updatePerson(editing.personId, { room: editing.room, title: editing.title, department: editing.department });
    setEditing(null);
    list.reload();
  };
  return (
    <ul className="space-y-2">
      {list.loading && <Spinner label={t('common.loading')} />}
      {(list.data ?? []).map((p) =>
        editing?.personId === p.personId ? (
          <li key={p.personId}>
            <Card className="space-y-2">
              <p className="font-semibold">{p.name}</p>
              <label className="block text-sm text-text2">
                {t('admin.room')}
                <input value={editing.room ?? ''} onChange={(e) => setEditing({ ...editing, room: e.target.value })} className={input} />
              </label>
              <div className="flex gap-2">
                <Button onClick={() => void save()}>{t('admin.save')}</Button>
                <Button variant="secondary" onClick={() => setEditing(null)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </Card>
          </li>
        ) : (
          <li key={p.personId} className="flex items-center justify-between rounded-xl bg-card p-3">
            <span>
              {`${p.title ?? ''} ${p.name}`.trim()} · <span className="font-mono text-red">{p.room ?? '—'}</span>
            </span>
            <Button variant="ghost" onClick={() => setEditing(p)} aria-label={`${t('admin.edit')} ${p.name}`}>
              {t('admin.edit')}
            </Button>
          </li>
        ),
      )}
    </ul>
  );
}

function ModelTab() {
  const { t } = useTranslation();
  const [msg, setMsg] = useState<string | null>(null);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const r = await api.admin.importFingerprints(file);
      setMsg(t('admin.imported', { rows: r.rows }));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Card className="space-y-3">
      <label className="block">
        <span className="font-semibold">{t('admin.importCsv')}</span>
        <span className="block text-sm text-text2">{t('admin.importHint')}</span>
        <input type="file" accept=".csv,text/csv" onChange={(e) => void upload(e.target.files?.[0])} className="mt-2 block text-sm" />
      </label>
      <Button
        variant="secondary"
        onClick={() =>
          void api.admin
            .recalibrate()
            .then((r) => setMsg(r.status))
            .catch((e: Error) => setMsg(e.message))
        }
      >
        {t('admin.retrain')}
      </Button>
      {msg && (
        <p role="status" className="text-sm text-text2">
          {msg}
        </p>
      )}
    </Card>
  );
}

function AuditTab() {
  const { t } = useTranslation();
  const list = useAsync(() => api.admin.audit(), []);
  return (
    <ul className="space-y-1 font-mono text-xs">
      {list.data?.length === 0 && <li className="text-text2">{t('admin.noAudit')}</li>}
      {(list.data ?? []).map((a) => (
        <li key={a.id} className="rounded-lg bg-card px-3 py-2">
          {new Date(a.performedAt).toLocaleString()} · {a.adminId} · {a.action} {a.table} {a.recordId ?? ''}
        </li>
      ))}
    </ul>
  );
}

const TABS = ['rooms', 'people', 'model', 'audit'] as const;

export function AdminScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [tab, setTab] = useState<(typeof TABS)[number]>('rooms');
  if (!adminSession.isLoggedIn) return <Navigate to="/admin/login" replace />;
  return (
    <Screen
      menu={false}
      title={t('admin.title')}
      actions={
        <Button
          variant="ghost"
          onClick={() => {
            api.admin.logout();
            navigate('/admin/login');
          }}
        >
          {t('admin.logout')}
        </Button>
      }
    >
      <div role="tablist" aria-label={t('admin.title')} className="grid grid-cols-4 gap-1">
        {TABS.map((x) => (
          <Button key={x} role="tab" aria-selected={tab === x} variant={tab === x ? 'primary' : 'secondary'} className="px-1 text-sm" onClick={() => setTab(x)}>
            {t(`admin.tab.${x}`)}
          </Button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'rooms' && <RoomsTab />}
        {tab === 'people' && <PeopleTab />}
        {tab === 'model' && <ModelTab />}
        {tab === 'audit' && <AuditTab />}
      </div>
    </Screen>
  );
}
