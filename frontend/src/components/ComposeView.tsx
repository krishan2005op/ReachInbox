import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Sender } from '../types/api';
import { extractEmails, isValidEmail } from '../lib/parse-leads';
import { Icon } from './Icon';

export interface ScheduleFormValues {
  senderId: string;
  recipients: string[];
  subject: string;
  body: string;
  startAt: string;
  delayBetweenMs: number;
  hourlyLimit: number;
}

interface ComposeViewProps {
  senders: Sender[];
  onBack: () => void;
  onCreateSender: (input: { email: string; displayName: string; smtpUsername: string; smtpPassword: string }) => Promise<void>;
  onSchedule: (values: ScheduleFormValues) => Promise<void>;
}

const MAX_LEAD_FILE_BYTES = 5 * 1024 * 1024;

function localDateTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function ComposeView({ senders, onBack, onCreateSender, onSchedule }: ComposeViewProps) {
  const [senderId, setSenderId] = useState(senders[0]?.id ?? '');
  const [recipients, setRecipients] = useState<string[]>([]);
  const [recipientText, setRecipientText] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sendAt, setSendAt] = useState('');
  const [delaySeconds, setDelaySeconds] = useState(2);
  const [hourlyLimit, setHourlyLimit] = useState(200);
  const [leadFileName, setLeadFileName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const [showSenderForm, setShowSenderForm] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!senderId && senders.length) setSenderId(senders[0]!.id);
  }, [senderId, senders]);

  function addAddresses(raw: string) {
    const candidates = raw.split(/[\s,;]+/).map((part) => part.trim().replace(/^<|>$/g, '')).filter(Boolean);
    const valid = candidates.filter(isValidEmail);
    const invalid = candidates.filter((candidate) => !isValidEmail(candidate));
    const combined = [...new Set([...recipients, ...valid])];
    if (combined.length > 10_000) {
      setError('A schedule can include at most 10,000 recipients.');
      return;
    }
    setRecipients(combined);
    setRecipientText('');
    if (invalid.length) setError(`Check these email addresses: ${invalid.slice(0, 3).join(', ')}${invalid.length > 3 ? ', …' : ''}`);
    else setError('');
  }

  function handleRecipientKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === ',' || event.key === ' ') {
      event.preventDefault();
      addAddresses(recipientText);
    }
    if (event.key === 'Backspace' && !recipientText && recipients.length) {
      setRecipients((current) => current.slice(0, -1));
    }
  }

  async function handleFile(file?: File) {
    if (!file) return;
    setError('');
    if (!/\.(csv|txt)$/i.test(file.name) && !['text/csv', 'text/plain', 'application/vnd.ms-excel'].includes(file.type)) {
      setError('Choose a .csv or .txt file of email leads.');
      if (fileInput.current) fileInput.current.value = '';
      return;
    }
    if (file.size > MAX_LEAD_FILE_BYTES) {
      setError('Lead files must be 5 MB or smaller.');
      if (fileInput.current) fileInput.current.value = '';
      return;
    }
    try {
      const detected = extractEmails(await file.text());
      if (!detected.length) {
        setError('No email addresses were found in that file.');
        return;
      }
      setRecipients((current) => {
        const combined = [...new Set([...current, ...detected])];
        if (combined.length > 10_000) {
          setError('A schedule can include at most 10,000 recipients.');
          return current;
        }
        return combined;
      });
      setLeadFileName(file.name);
    } catch {
      setError('Could not read that file. Try saving it as UTF-8 CSV or text.');
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!senderId) { setError('Choose a sender before scheduling.'); return; }
    if (!recipients.length) { setError('Add at least one recipient or upload a lead list.'); return; }
    if (recipients.length > 10_000) { setError('A schedule can include at most 10,000 recipients.'); return; }
    if (!subject.trim()) { setError('Enter a subject.'); return; }
    if (!body.trim()) { setError('Write an email message.'); return; }
    if (!Number.isFinite(delaySeconds) || delaySeconds < 1 || delaySeconds > 86_400) { setError('Delay must be between 1 second and 24 hours.'); return; }
    if (!Number.isInteger(hourlyLimit) || hourlyLimit < 1) { setError('Hourly limit must be a positive whole number.'); return; }
    const start = sendAt ? new Date(sendAt) : new Date(Date.now() + 3_000);
    if (!Number.isFinite(start.getTime())) { setError('Choose a valid send date and time.'); return; }
    setSaving(true);
    try {
      await onSchedule({ senderId, recipients, subject: subject.trim(), body: body.trim(), startAt: start.toISOString(), delayBetweenMs: Math.round(delaySeconds * 1_000), hourlyLimit });
    } catch (scheduleError) {
      setError(scheduleError instanceof Error ? scheduleError.message : 'Could not schedule the email.');
    } finally { setSaving(false); }
  }

  function choosePreset(hour?: number) {
    const date = new Date();
    date.setDate(date.getDate() + 1);
    if (hour === undefined) date.setHours(date.getHours(), 0, 0, 0);
    else date.setHours(hour, 0, 0, 0);
    setSendAt(localDateTime(date));
    setShowSchedule(false);
  }

  return (
    <section className="compose-view">
      <div className="compose-heading">
        <div className="compose-title"><button className="icon-button" onClick={onBack} aria-label="Back to emails"><Icon name="back"/></button><h1>Compose New Email</h1></div>
        <div className="compose-actions">
          <input ref={fileInput} className="visually-hidden" type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(event) => void handleFile(event.target.files?.[0])}/>
          <button className="icon-button compose-tool" type="button" onClick={() => fileInput.current?.click()} aria-label="Upload lead list"><Icon name="paperclip"/><span>{recipients.length || ''}</span></button>
          <div className="schedule-menu-wrap">
            <button className={`icon-button compose-tool ${showSchedule ? 'is-selected' : ''}`} type="button" onClick={() => setShowSchedule((value) => !value)} aria-label="Choose send time"><Icon name="clock"/></button>
            {showSchedule && <div className="schedule-popover">
              <h3>Send later</h3>
              <label className="schedule-date-label">Pick date &amp; time<Icon name="calendar" size={15}/><input type="datetime-local" min={localDateTime(new Date())} value={sendAt} onChange={(event) => setSendAt(event.target.value)}/></label>
              <div className="schedule-presets">
                <button type="button" onClick={() => choosePreset()}>Tomorrow</button>
                <button type="button" onClick={() => choosePreset(10)}>Tomorrow, 10:00 AM</button>
                <button type="button" onClick={() => choosePreset(11)}>Tomorrow, 11:00 AM</button>
                <button type="button" onClick={() => choosePreset(15)}>Tomorrow, 3:00 PM</button>
              </div>
              <div className="schedule-popover-actions"><button type="button" className="quiet-button" onClick={() => { setSendAt(''); setShowSchedule(false); }}>Cancel</button><button type="button" className="done-button" onClick={() => setShowSchedule(false)}>Done</button></div>
            </div>}
          </div>
          <button className="send-button" type="submit" form="compose-form" disabled={saving || !senders.length}>{saving ? <><span className="button-spinner"/>Scheduling</> : sendAt ? 'Schedule' : 'Send'}<Icon name="send" size={14}/></button>
        </div>
      </div>

      {!senders.length ? <div className="no-sender-panel">
        {!showSenderForm ? <><div className="empty-icon"><Icon name="mail" size={22}/></div><h2>Connect an email sender</h2><p>Add your Ethereal SMTP sender to compose and schedule emails.</p><button className="compose-empty-button" onClick={() => setShowSenderForm(true)}><Icon name="plus" size={15}/> Add sender</button></> : <SenderForm onCancel={() => setShowSenderForm(false)} onCreate={async (input) => { await onCreateSender(input); setShowSenderForm(false); }}/ >}
      </div> : <form id="compose-form" className="compose-form" onSubmit={(event) => void handleSubmit(event)}>
        <div className="compose-line"><label htmlFor="sender-select">From</label><select id="sender-select" className="sender-select" value={senderId} onChange={(event) => setSenderId(event.target.value)}>{senders.filter((sender) => sender.isEnabled).map((sender) => <option key={sender.id} value={sender.id}>{sender.displayName ? `${sender.displayName} · ` : ''}{sender.email}</option>)}</select><button type="button" className="add-sender-link" onClick={() => setShowSenderForm((visible) => !visible)}><Icon name="plus" size={14}/> Add sender</button></div>
        {showSenderForm && <div className="sender-inline-form"><SenderForm onCancel={() => setShowSenderForm(false)} onCreate={async (input) => { await onCreateSender(input); setShowSenderForm(false); }}/></div>}
        <div className="compose-line recipients-line"><label htmlFor="recipient-entry">To</label><div className="recipient-entry-wrap">
          <div className="recipient-chips">{recipients.map((recipient) => <span className="recipient-chip" key={recipient}>{recipient}<button type="button" onClick={() => setRecipients((current) => current.filter((item) => item !== recipient))} aria-label={`Remove ${recipient}`}><Icon name="close" size={12}/></button></span>)}
            <input id="recipient-entry" type="text" inputMode="email" autoComplete="off" placeholder={recipients.length ? 'Add another email…' : 'recipient@example.com'} value={recipientText} onChange={(event) => setRecipientText(event.target.value)} onKeyDown={handleRecipientKeyDown} onBlur={() => recipientText.trim() && addAddresses(recipientText)}/>
          </div>
          <button className="upload-list-button" type="button" onClick={() => fileInput.current?.click()}><Icon name="upload" size={14}/>Upload List</button>
        </div></div>
        {(recipients.length > 0 || leadFileName) && <div className="lead-summary"><Icon name="check" size={13}/>{recipients.length} email {recipients.length === 1 ? 'address' : 'addresses'} detected{leadFileName ? ` from ${leadFileName}` : ''}</div>}
        <div className="compose-line subject-line"><label htmlFor="subject-input">Subject</label><input id="subject-input" className="subject-input" value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Subject" maxLength={998}/></div>
        <div className="schedule-settings"><label>Delay between emails<span className="number-with-unit"><input type="number" min={1} max={86400} value={delaySeconds} onChange={(event) => setDelaySeconds(Number(event.target.value))}/><span>sec</span></span></label><label>Hourly limit<span className="number-with-unit"><input type="number" min={1} value={hourlyLimit} onChange={(event) => setHourlyLimit(Number(event.target.value))}/><span>/ hr</span></span></label><span className="schedule-hint">Configured per sender</span></div>
        <div className="body-editor"><label htmlFor="body-input" className="visually-hidden">Email message</label><textarea id="body-input" value={body} onChange={(event) => setBody(event.target.value)} placeholder="Write your email…" maxLength={100_000}/><div className="editor-footer"><span>{body.length.toLocaleString()} characters</span><span>{sendAt ? `Scheduled for ${new Date(sendAt).toLocaleString()}` : 'Sending as soon as a worker slot is available'}</span></div></div>
        {error && <div className="form-error" role="alert"><Icon name="alert" size={16}/>{error}</div>}
      </form>}
    </section>
  );
}

function SenderForm({ onCreate, onCancel }: { onCreate: (input: { email: string; displayName: string; smtpUsername: string; smtpPassword: string }) => Promise<void>; onCancel: () => void }) {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [smtpUsername, setSmtpUsername] = useState('');
  const [smtpPassword, setSmtpPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setSaving(true);
    try { await onCreate({ email, displayName, smtpUsername, smtpPassword }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not verify this sender.'); }
    finally { setSaving(false); }
  }
  return <form className="sender-form" onSubmit={(event) => void submit(event)}>
    <div className="sender-form-heading"><div><h3>Add Ethereal sender</h3><p>Credentials are encrypted and verified before saving.</p></div><button type="button" className="icon-button" onClick={onCancel} aria-label="Close sender form"><Icon name="close" size={17}/></button></div>
    <label>Sender email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="sender@ethereal.email" required autoComplete="email"/></label>
    <label>Display name<input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="ReachInbox Demo" maxLength={200}/></label>
    <label>Ethereal SMTP username<input value={smtpUsername} onChange={(event) => setSmtpUsername(event.target.value)} required autoComplete="off"/></label>
    <label>Ethereal SMTP password<input type="password" value={smtpPassword} onChange={(event) => setSmtpPassword(event.target.value)} required autoComplete="new-password"/></label>
    <p className="sender-host-note">Using smtp.ethereal.email on port 587 (STARTTLS).</p>
    {error && <div className="form-error" role="alert">{error}</div>}
    <div className="sender-form-actions"><button type="button" className="quiet-button" onClick={onCancel}>Cancel</button><button type="submit" className="send-button" disabled={saving}>{saving ? 'Verifying…' : 'Verify & add sender'}</button></div>
  </form>;
}
