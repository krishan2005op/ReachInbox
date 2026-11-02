import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './lib/api';
import { EmailDetail } from './components/EmailDetail';
import { EmailList } from './components/EmailList';
import { Icon } from './components/Icon';
import { LoginView } from './components/LoginView';
import { Sidebar, type DashboardSection } from './components/Sidebar';
import { ComposeView, type ScheduleFormValues } from './components/ComposeView';
import type { AuthUser, EmailRecord, Sender, SlackStatus } from './types/api';

type Screen = 'list' | 'compose' | 'detail';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authMode, setAuthMode] = useState<'google' | 'development'>('development');
  const [emails, setEmails] = useState<EmailRecord[]>([]);
  const [senders, setSenders] = useState<Sender[]>([]);
  const [slack, setSlack] = useState<SlackStatus | null>(null);
  const [section, setSection] = useState<DashboardSection>('scheduled');
  const [screen, setScreen] = useState<Screen>('list');
  const [selectedEmail, setSelectedEmail] = useState<EmailRecord | null>(null);
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState<EmailRecord[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const searchSequence = useRef(0);

  const loadWorkspace = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const auth = await api.getCurrentUser();
      setUser(auth.user);
      setAuthMode(auth.authMode);
      const [emailResult, senderResult, slackResult] = await Promise.allSettled([api.listEmails(), api.listSenders(), api.slackStatus()]);
      if (emailResult.status === 'fulfilled') setEmails(emailResult.value);
      else setError(emailResult.reason instanceof Error ? emailResult.reason.message : 'Could not load emails.');
      if (senderResult.status === 'fulfilled') setSenders(senderResult.value);
      if (slackResult.status === 'fulfilled') setSlack(slackResult.value);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not connect to ReachInbox.';
      if (/sign in|session/i.test(message)) setUser(null);
      else setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get('authError');
    const slackError = params.get('slackError');
    if (authError) setToast(`Google sign-in failed: ${authError}`);
    if (slackError) setToast(`Slack connection failed: ${slackError}`);
    if (authError || slackError) window.history.replaceState({}, '', window.location.pathname);
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    const query = search.trim();
    const sequence = ++searchSequence.current;
    if (query.length < 2) {
      setSearchResults(null);
      setSearching(false);
      return;
    }
    setSearchResults(null);
    setError('');
    const timer = window.setTimeout(() => {
      setSearching(true);
      void api.searchEmails(query).then((results) => {
        if (searchSequence.current === sequence) setSearchResults(results);
      }).catch((cause: unknown) => {
        if (searchSequence.current === sequence) setError(cause instanceof Error ? `Search unavailable: ${cause.message}` : 'Search is unavailable.');
      }).finally(() => {
        if (searchSequence.current === sequence) setSearching(false);
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 4_500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const scheduledCount = useMemo(() => emails.filter((email) => ['SCHEDULED', 'QUEUED', 'SENDING'].includes(email.status)).length, [emails]);
  const sentCount = useMemo(() => emails.filter((email) => ['SENT', 'FAILED', 'AMBIGUOUS'].includes(email.status)).length, [emails]);

  async function logout() {
    try {
      await api.logout();
      setUser(null);
      setToast('You have been logged out.');
    } catch (cause) { setToast(cause instanceof Error ? cause.message : 'Could not log out.'); }
  }

  async function disconnectSlack() {
    try {
      await api.disconnectSlack();
      setSlack({ connected: false });
      setToast('Slack has been disconnected.');
    } catch (cause) { setToast(cause instanceof Error ? cause.message : 'Could not disconnect Slack.'); }
  }

  async function createSender(input: { email: string; displayName: string; smtpUsername: string; smtpPassword: string }) {
    const sender = await api.createSender({ ...input, smtpHost: 'smtp.ethereal.email', smtpPort: 587, smtpSecure: false });
    setSenders((current) => [sender, ...current]);
    setToast('Ethereal sender verified and added.');
  }

  async function schedule(values: ScheduleFormValues) {
    const result = await api.schedule(values);
    setToast(`Scheduled ${result.totalEmails} email${result.totalEmails === 1 ? '' : 's'}.`);
    setSection('scheduled');
    setScreen('list');
    setSelectedEmail(null);
    await loadWorkspace(false);
  }

  function openEmail(email: EmailRecord) {
    setSelectedEmail(email);
    setScreen('detail');
  }

  function refresh() {
    setRefreshing(true);
    void loadWorkspace(false);
  }

  if (loading) return <main className="dashboard-loading"><span className="spinner"/>Preparing your inbox…</main>;
  if (!user) return <LoginView error={error || toast} />;

  const query = search.trim().toLocaleLowerCase();
  const records = searchResults ?? (query.length >= 2 ? emails.filter((email) =>
    `${email.recipient} ${email.subject} ${email.body}`.toLocaleLowerCase().includes(query),
  ) : query ? emails.filter((email) =>
    `${email.recipient} ${email.subject} ${email.body}`.toLocaleLowerCase().includes(query),
  ) : emails);
  const screenHeading = section === 'scheduled' ? 'Scheduled' : 'Sent';

  return (
    <div className="app-shell">
      <Sidebar user={user} authMode={authMode} slack={slack} activeSection={section} scheduledCount={scheduledCount} sentCount={sentCount}
        onSectionChange={(next) => { setSection(next); setScreen('list'); setSelectedEmail(null); }}
        onCompose={() => { setScreen('compose'); setSelectedEmail(null); }} onLogout={() => void logout()} onDisconnectSlack={() => void disconnectSlack()}/>
      <main className="main-panel">
        {screen === 'compose'
          ? <ComposeView senders={senders} onBack={() => setScreen('list')} onCreateSender={createSender} onSchedule={schedule}/>
          : screen === 'detail' && selectedEmail
            ? <EmailDetail email={selectedEmail} onBack={() => setScreen('list')}/>
            : <>
              <header className="list-toolbar">
                <label className="search-box"><Icon name="search" size={16}/><input aria-label="Search emails" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)}/>{searching && <span className="search-spinner"/>}{search && <button type="button" className="clear-search" onClick={() => setSearch('')} aria-label="Clear search"><Icon name="close" size={14}/></button>}</label>
                <span className="toolbar-spacer"/>
                <button className={`icon-button toolbar-icon ${refreshing ? 'is-refreshing' : ''}`} onClick={refresh} aria-label="Refresh emails" disabled={refreshing}><Icon name="refresh" size={16}/></button>
                <button className="mobile-compose" onClick={() => setScreen('compose')}><Icon name="plus" size={15}/> Compose</button>
              </header>
              {toast && <div className="toast" role="status"><Icon name="check" size={16}/>{toast}<button onClick={() => setToast('')} aria-label="Dismiss notification"><Icon name="close" size={14}/></button></div>}
              {error && <div className="global-error" role="alert">{error}<button onClick={() => setError('')} aria-label="Dismiss error"><Icon name="close" size={14}/></button></div>}
              <div className="list-title-row"><h1>{screenHeading}</h1><span>{search.trim().length >= 2 ? `${records.length} matches` : `${section === 'scheduled' ? scheduledCount : sentCount} emails`}</span></div>
              <EmailList section={section} emails={records} loading={searching || refreshing} error={error} searchQuery={search} onSelect={openEmail} onRefresh={refresh} onCompose={() => setScreen('compose')}/>
            </>}
      </main>
    </div>
  );
}
