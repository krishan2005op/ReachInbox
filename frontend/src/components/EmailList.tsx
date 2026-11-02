import type { EmailRecord, EmailStatus } from '../types/api';
import type { DashboardSection } from './Sidebar';
import { Icon } from './Icon';

interface EmailListProps {
  section: DashboardSection;
  emails: EmailRecord[];
  loading: boolean;
  error: string;
  searchQuery: string;
  onSelect: (email: EmailRecord) => void;
  onRefresh: () => void;
  onCompose: () => void;
}

const scheduledStatuses: EmailStatus[] = ['SCHEDULED', 'QUEUED', 'SENDING'];

function dateLabel(email: EmailRecord, section: DashboardSection) {
  const value = section === 'sent' ? email.sentAt ?? email.scheduledAt : email.scheduledAt;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Time unavailable' : date.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function statusLabel(status: EmailStatus) {
  return ({ SCHEDULED: 'Scheduled', QUEUED: 'Queued', SENDING: 'Sending', SENT: 'Sent', FAILED: 'Failed', AMBIGUOUS: 'Needs review' })[status];
}

export function EmailList({ section, emails, loading, error, searchQuery, onSelect, onRefresh, onCompose }: EmailListProps) {
  const relevant = emails.filter((email) => section === 'scheduled' ? scheduledStatuses.includes(email.status) : ['SENT', 'FAILED', 'AMBIGUOUS'].includes(email.status));
  return (
    <section className="email-list" aria-label={section === 'scheduled' ? 'Scheduled emails' : 'Sent emails'}>
      {loading && <div className="list-state"><span className="spinner"/>Loading emails…</div>}
      {!loading && error && <div className="list-state error-state"><Icon name="alert"/><span>{error}</span><button className="inline-action" onClick={onRefresh}>Try again</button></div>}
      {!loading && !error && relevant.length === 0 && <div className="empty-state">
        <div className="empty-icon"><Icon name={section === 'scheduled' ? 'clock' : 'sent'} size={23}/></div>
        <h2>{searchQuery ? 'No matching emails' : section === 'scheduled' ? 'Nothing scheduled yet' : 'No sent emails yet'}</h2>
        <p>{searchQuery ? 'Try a different recipient, subject, or phrase.' : section === 'scheduled' ? 'Compose a message and choose when it should go out.' : 'Successfully delivered messages will show up here.'}</p>
        {!searchQuery && section === 'scheduled' && <button className="compose-empty-button" onClick={onCompose}><Icon name="plus" size={15}/> Compose new email</button>}
      </div>}
      {!loading && !error && relevant.length > 0 && <div className="rows-wrap">
        {relevant.map((email) => <button className="email-row" key={email.id} onClick={() => onSelect(email)}>
          <span className="row-recipient" title={email.recipient}>To: {email.recipient}</span>
          <span className={`status-pill status-${email.status.toLowerCase()}`}>{section === 'scheduled' && <Icon name="clock" size={12}/>} {statusLabel(email.status)}</span>
          <span className="row-subject" title={email.subject}>{email.subject}<span className="row-snippet"> — {email.body.replace(/\s+/g, ' ').slice(0, 100)}</span></span>
          <span className="row-date">{dateLabel(email, section)}</span>
          <Icon className="row-chevron" name="chevron" size={15}/>
        </button>)}
      </div>}
    </section>
  );
}
