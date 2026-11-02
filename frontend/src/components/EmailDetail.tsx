import type { EmailRecord } from '../types/api';
import { Icon } from './Icon';

export function EmailDetail({ email, onBack }: { email: EmailRecord; onBack: () => void }) {
  const time = email.sentAt ?? email.scheduledAt;
  return (
    <section className="detail-view">
      <div className="detail-toolbar"><button className="icon-button" onClick={onBack} aria-label="Back to emails"><Icon name="back"/></button><span className="detail-subject">{email.subject || '(no subject)'}</span><span className="detail-status">{email.status.toLowerCase()}</span></div>
      <div className="detail-message">
        <div className="sender-monogram">{email.recipient.slice(0, 1).toUpperCase()}</div>
        <div className="detail-main">
          <div className="detail-address"><strong>To: {email.recipient}</strong><time>{new Date(time).toLocaleString()}</time></div>
          <div className="detail-meta">ReachInbox delivery <span>•</span> {email.status.toLowerCase()}</div>
          <h1>{email.subject || '(no subject)'}</h1>
          <div className="detail-body">{email.body}</div>
          {email.smtpPreviewUrl && <a className="preview-link" href={email.smtpPreviewUrl} target="_blank" rel="noreferrer">Open captured email in Ethereal <span>↗</span></a>}
        </div>
      </div>
    </section>
  );
}
